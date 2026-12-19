# HiShot Tally — SMS Provider Adapter

from abc import ABC, abstractmethod
from typing import Protocol
import structlog

from app.core.config import settings

logger = structlog.get_logger()


class SMSProvider(Protocol):
    """SMS Provider interface."""

    async def send(self, to: str, message: str) -> bool:
        """Send SMS. Returns True on success."""
        ...

    @property
    def name(self) -> str:
        """Provider name for logging."""
        ...


class MockSMSProvider:
    """Mock SMS provider for development — prints to logs."""

    name = "mock"

    async def send(self, to: str, message: str) -> bool:
        logger.info("mock_sms_sent", to=to, message=message)
        return True


class KavenegarSMSProvider:
    """Kavenegar SMS provider (Iran)."""

    name = "kavenegar"

    def __init__(self, api_key: str, sender: str):
        self.api_key = api_key
        self.sender = sender

    async def send(self, to: str, message: str) -> bool:
        import httpx
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                response = await client.post(
                    f"https://api.kavenegar.com/v1/{self.api_key}/sms/send.json",
                    data={
                        "receptor": to,
                        "message": message,
                        "sender": self.sender,
                    },
                )
                response.raise_for_status()
                data = response.json()
                return data.get("return", {}).get("status") == 200
        except Exception as e:
            logger.error("kavenegar_sms_failed", to=to, error=str(e))
            return False


class MelipayamakSMSProvider:
    """Melipayamak SMS provider (Iran)."""

    name = "melipayamak"

    def __init__(self, username: str, password: str, sender: str):
        self.username = username
        self.password = password
        self.sender = sender

    async def send(self, to: str, message: str) -> bool:
        import httpx
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                response = await client.post(
                    "http://api.payamak-panel.com/post/Send.asmx/SendSimpleSMS2",
                    data={
                        "username": self.username,
                        "password": self.password,
                        "to": to,
                        "from": self.sender,
                        "text": message,
                        "isflash": "false",
                    },
                )
                response.raise_for_status()
                # Parse XML response
                return "true" in response.text.lower()
        except Exception as e:
            logger.error("melipayamak_sms_failed", to=to, error=str(e))
            return False


def get_sms_provider() -> SMSProvider:
    """Factory to get configured SMS provider."""
    provider_name = settings.sms_provider.lower()

    if provider_name == "mock":
        return MockSMSProvider()
    elif provider_name == "kavenegar":
        if not settings.kavenegar_api_key:
            raise ValueError("KAVENEGAR_API_KEY not configured")
        return KavenegarSMSProvider(settings.kavenegar_api_key, settings.kavenegar_sender)
    elif provider_name == "melipayamak":
        if not settings.melipayamak_username or not settings.melipayamak_password:
            raise ValueError("MELIPAYAMAK credentials not configured")
        return MelipayamakSMSProvider(
            settings.melipayamak_username,
            settings.melipayamak_password,
            settings.melipayamak_sender,
        )
    else:
        raise ValueError(f"Unknown SMS provider: {provider_name}")


async def send_otp_sms(mobile: str, code: str, election_title: str) -> bool:
    """Send OTP SMS using configured provider."""
    provider = get_sms_provider()

    message = f"کد تایید {election_title}: {code}\nاین کد {settings.otp_expiry_minutes} دقیقه معتبر است."

    # Queue for async sending with retries (in production)
    # For now, send directly
    success = await provider.send(mobile, message)

    if not success:
        logger.warning("sms_send_failed", provider=provider.name, mobile=mobile)

    return success