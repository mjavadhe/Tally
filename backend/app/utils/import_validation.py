# HiShot Tally — Voter List Import Validation

from dataclasses import dataclass
from typing import Any
from uuid import UUID
import openpyxl
import phonenumbers
import structlog

logger = structlog.get_logger()


@dataclass
class ImportRow:
    """Parsed voter row."""
    row_num: int
    display_name: str
    mobile_raw: str
    mobile_normalized: str | None
    weight_raw: Any
    weight_rounded: int | None
    extra: dict
    errors: list[str]
    warnings: list[str]


@dataclass
class ImportPreview:
    """Import validation preview result."""
    total_rows: int
    valid_rows: int
    invalid_rows: int
    duplicate_mobiles: list[dict]
    rows: list[ImportRow]
    column_mapping: dict


def normalize_weight(value: Any) -> tuple[int | None, list[str], list[str]]:
    """
    Normalize weight value to integer (m²).
    Rounding: ROUND_HALF_UP (0.5 -> 1, 1.5 -> 2)
    Returns: (weight, errors, warnings)
    """
    errors = []
    warnings = []

    if value is None:
        errors.append("وزن (متراژ) خالی است")
        return None, errors, warnings

    try:
        # Handle string numbers with Persian digits
        if isinstance(value, str):
            persian_digits = "۰۱۲۳۴۵۶۷۸۹"
            arabic_digits = "٠١٢٣٤٥٦٧٨٩"
            ascii_digits = "0123456789"
            trans_table = str.maketrans(persian_digits + arabic_digits, ascii_digits * 2)
            value = value.translate(trans_table)
            value = value.replace(",", "").replace(" ", "")

        # Convert to float
        weight_float = float(value)

        if weight_float <= 0:
            errors.append("متراژ باید مثبت باشد")
            return None, errors, warnings

        # Round half up
        from decimal import Decimal, ROUND_HALF_UP
        weight_decimal = Decimal(str(weight_float))
        weight_rounded = int(weight_decimal.quantize(Decimal("1"), rounding=ROUND_HALF_UP))

        if weight_rounded <= 0:
            errors.append("متراژ پس از گرد کردن صفر یا منفی شد")
            return None, errors, warnings

        # Warn if rounded
        if abs(weight_float - weight_rounded) > 0.001:
            warnings.append(f"متراژ از {weight_float} به {weight_rounded} گرد شد")

        # Warn on suspicious outliers
        if weight_rounded > 1000:
            warnings.append(f"متراژ غیرعادی بالا: {weight_rounded} متر مربع")

        return weight_rounded, errors, warnings

    except (ValueError, TypeError) as e:
        errors.append(f"فرمت متراژ نامعتبر: {value}")
        return None, errors, warnings


def normalize_mobile(value: Any) -> tuple[str | None, list[str]]:
    """Normalize Iranian mobile number."""
    errors = []

    if value is None:
        errors.append("شماره موبایل خالی است")
        return None, errors

    # Convert to string and clean
    if isinstance(value, (int, float)):
        value = str(int(value))
    elif not isinstance(value, str):
        errors.append("فرمت موبایل نامعتبر")
        return None, errors

    # Convert Persian/Arabic digits
    persian_digits = "۰۱۲۳۴۵۶۷۸۹"
    arabic_digits = "٠١٢٣٤٥٦٧٨٩"
    ascii_digits = "0123456789"
    trans_table = str.maketrans(persian_digits + arabic_digits, ascii_digits * 2)
    cleaned = value.translate(trans_table)

    # Remove non-digit characters except +
    cleaned = "".join(c for c in cleaned if c.isdigit() or c == "+")

    # Handle prefixes
    if cleaned.startswith("+98"):
        cleaned = "0" + cleaned[3:]
    elif cleaned.startswith("0098"):
        cleaned = "0" + cleaned[4:]
    elif cleaned.startswith("98") and len(cleaned) == 12:
        cleaned = "0" + cleaned[2:]

    # Validate Iranian mobile format: 09XXXXXXXXX (11 digits)
    if len(cleaned) == 11 and cleaned.startswith("09"):
        return cleaned, errors
    elif len(cleaned) == 10 and cleaned.startswith("9"):
        return "0" + cleaned, errors

    errors.append(f"فرمت شماره موبایل ایرانی نامعتبر: {value}")
    return None, errors


def parse_excel_file(file_bytes: bytes, column_mapping: dict) -> ImportPreview:
    """
    Parse Excel/CSV file and validate voter data.
    column_mapping: {"name": "A", "mobile": "B", "weight": "C", ...}
    """
    workbook = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    sheet = workbook.active

    rows = []
    seen_mobiles = {}
    duplicate_mobiles = []

    # Find header row (assume row 1)
    header_row = 1
    data_start_row = 2

    for row_idx, row in enumerate(sheet.iter_rows(min_row=data_start_row, values_only=False), data_start_row):
        # Stop at empty rows (3 consecutive empty)
        if all(cell.value is None for cell in row):
            break

        # Extract values based on column mapping
        def get_cell(col_letter: str):
            col_idx = openpyxl.utils.column_index_from_string(col_letter) - 1
            if col_idx < len(row):
                return row[col_idx].value
            return None

        display_name = str(get_cell(column_mapping.get("name", "A")) or "").strip()
        mobile_raw = get_cell(column_mapping.get("mobile", "B"))
        weight_raw = get_cell(column_mapping.get("weight", "C"))

        # Normalize
        mobile_normalized, mobile_errors = normalize_mobile(mobile_raw)
        weight_rounded, weight_errors, weight_warnings = normalize_weight(weight_raw)

        # Collect extra columns
        extra = {}
        for key, col in column_mapping.items():
            if key not in ("name", "mobile", "weight"):
                extra[key] = get_cell(col)

        errors = mobile_errors + weight_errors
        warnings = weight_warnings

        if not display_name:
            errors.append("نام خالی است")

        import_row = ImportRow(
            row_num=row_idx,
            display_name=display_name,
            mobile_raw=str(mobile_raw) if mobile_raw else "",
            mobile_normalized=mobile_normalized,
            weight_raw=weight_raw,
            weight_rounded=weight_rounded,
            extra=extra,
            errors=errors,
            warnings=warnings,
        )
        rows.append(import_row)

        # Track duplicates
        if mobile_normalized:
            if mobile_normalized in seen_mobiles:
                seen_mobiles[mobile_normalized].append(row_idx)
            else:
                seen_mobiles[mobile_normalized] = [row_idx]

    # Build duplicate report
    for mobile, row_nums in seen_mobiles.items():
        if len(row_nums) > 1:
            duplicate_mobiles.append({"mobile": mobile, "rows": row_nums})

    valid = sum(1 for r in rows if not r.errors)
    invalid = len(rows) - valid

    return ImportPreview(
        total_rows=len(rows),
        valid_rows=valid,
        invalid_rows=invalid,
        duplicate_mobiles=duplicate_mobiles,
        rows=rows,
        column_mapping=column_mapping,
    )


# Import at top
import io