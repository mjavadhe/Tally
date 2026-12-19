# HiShot Tally — Export Service
# Excel and PDF exports for election results

import io
import json
from datetime import datetime
from uuid import UUID
import structlog

from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy import select

from app.core.database import create_session
from app.core.security import current_date_tehran
from app.models.audit import AuditLog
from app.models.ballot import Ballot, BallotSelection
from app.models.candidate import Candidate
from app.models.election import Election
from app.models.voter import Voter
from app.models.voter_participation import VoterParticipation, ParticipationState
from app.services.scoring import compute_scores

logger = structlog.get_logger()


# ---------------------------------------------------------------------------
# Excel Export
# ---------------------------------------------------------------------------
async def export_results_excel(election_id: UUID) -> bytes:
    """Generate Excel workbook with election results."""
    session = create_session()
    try:
        results = await compute_scores(election_id)
        election = await session.get(Election, election_id)

        wb = Workbook()

        # Styles
        header_font = Font(bold=True, size=12, color="FFFFFF")
        header_fill = PatternFill(start_color="007C91", end_color="007C91", fill_type="solid")
        title_font = Font(bold=True, size=14)
        winner_fill = PatternFill(start_color="E8F5E9", end_color="E8F5E9", fill_type="solid")
        thin_border = Border(
            left=Side(style="thin"),
            right=Side(style="thin"),
            top=Side(style="thin"),
            bottom=Side(style="thin"),
        )
        center_align = Alignment(horizontal="center", vertical="center")
        rtl_align = Alignment(horizontal="right", vertical="center", readingOrder=2)

        # ================================================================
        # Sheet 1: Ranking
        # ================================================================
        ws1 = wb.active
        ws1.title = "نتایج رتبه‌بندی"
        ws1.sheet_view.rightToLeft = True

        # Title
        ws1.merge_cells("A1:F1")
        ws1["A1"] = f"نتایج انتخاب: {election.title}"
        ws1["A1"].font = title_font
        ws1["A1"].alignment = center_align

        ws1.merge_cells("A2:F2")
        ws1["A2"] = f"تاریخ گزارش: {current_date_tehran()}"
        ws1["A2"].alignment = center_align

        # Headers
        headers = ["رتبه", "کاندیدا", "امتیاز", "تعداد رأی‌دهندگان", "وضعیت برنده", "توضیحات"]
        for col, header in enumerate(headers, 1):
            cell = ws1.cell(row=4, column=col, value=header)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = center_align
            cell.border = thin_border

        # Data
        for idx, candidate in enumerate(results.candidates):
            row = idx + 5
            is_winner = candidate.rank <= results.winners_cutoff_rank

            ws1.cell(row=row, column=1, value=candidate.rank).alignment = center_align
            ws1.cell(row=row, column=2, value=candidate.candidate_name).alignment = rtl_align
            ws1.cell(row=row, column=3, value=candidate.score).alignment = center_align
            ws1.cell(row=row, column=4, value=candidate.voter_count).alignment = center_align
            ws1.cell(row=row, column=5, value="برنده" if is_winner else "").alignment = center_align
            ws1.cell(row=row, column=6, value="").alignment = rtl_align

            for col in range(1, 7):
                cell = ws1.cell(row=row, column=col)
                cell.border = thin_border
                if is_winner:
                    cell.fill = winner_fill

        # Column widths
        ws1.column_dimensions["A"].width = 8
        ws1.column_dimensions["B"].width = 30
        ws1.column_dimensions["C"].width = 12
        ws1.column_dimensions["D"].width = 18
        ws1.column_dimensions["E"].width = 14
        ws1.column_dimensions["F"].width = 30

        # ================================================================
        # Sheet 2: Participation
        # ================================================================
        ws2 = wb.create_sheet("مشارکت")
        ws2.sheet_view.rightToLeft = True

        ws2.merge_cells("A1:C1")
        ws2["A1"] = f"آمار مشارکت: {election.title}"
        ws2["A1"].font = title_font
        ws2["A1"].alignment = center_align

        participation_headers = ["شاخص", "مقدار", "توضیحات"]
        for col, header in enumerate(participation_headers, 1):
            cell = ws2.cell(row=3, column=col, value=header)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = center_align
            cell.border = thin_border

        participation_data = [
            ("کل رأی‌دهندگان واجد شرایط", results.total_voters, ""),
            ("رأی‌دهندگان شرکت‌کننده", results.total_voted, ""),
            ("نرخ مشارکت", f"{results.total_voted / results.total_voters * 100:.1f}%" if results.total_voters > 0 else "0%", ""),
            ("تعداد برندگان", results.winners_cutoff_rank, ""),
        ]

        for row_idx, (metric, value, desc) in enumerate(participation_data, 4):
            ws2.cell(row=row_idx, column=1, value=metric).alignment = rtl_align
            ws2.cell(row=row_idx, column=2, value=value).alignment = center_align
            ws2.cell(row=row_idx, column=3, value=desc).alignment = rtl_align
            for col in range(1, 4):
                ws2.cell(row=row_idx, column=col).border = thin_border

        ws2.column_dimensions["A"].width = 30
        ws2.column_dimensions["B"].width = 20
        ws2.column_dimensions["C"].width = 30

        # ================================================================
        # Sheet 3: Participation List (status only, no choices)
        # ================================================================
        ws3 = wb.create_sheet("لیست رأی‌دهندگان")
        ws3.sheet_view.rightToLeft = True

        ws3.merge_cells("A1:F1")
        ws3["A1"] = f"وضعیت رأی‌دهندگان: {election.title}"
        ws3["A1"].font = title_font
        ws3["A1"].alignment = center_align

        part_headers = ["نام", "موبایل", "وزن (متر مربع)", "وضعیت", "تاریخ رأی", "توضیحات"]
        for col, header in enumerate(part_headers, 1):
            cell = ws3.cell(row=3, column=col, value=header)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = center_align
            cell.border = thin_border

        # Get participation data
        from sqlalchemy import select
        part_result = await session.execute(
            select(Voter, VoterParticipation)
            .join(VoterParticipation, Voter.id == VoterParticipation.voter_id)
            .where(Voter.election_id == election_id)
            .order_by(Voter.display_name)
        )

        for row_idx, (voter, participation) in enumerate(part_result, 4):
            ws3.cell(row=row_idx, column=1, value=voter.display_name).alignment = rtl_align
            ws3.cell(row=row_idx, column=2, value=voter.mobile_normalized).alignment = center_align
            ws3.cell(row=row_idx, column=3, value=voter.weight).alignment = center_align
            ws3.cell(row=row_idx, column=4, value=participation.state.value if participation else "not_started").alignment = center_align
            ws3.cell(row=row_idx, column=5, value=participation.coarse_submitted_date.isoformat() if participation and participation.coarse_submitted_date else "").alignment = center_align
            ws3.cell(row=row_idx, column=6, value="").alignment = rtl_align
            for col in range(1, 7):
                ws3.cell(row=row_idx, column=col).border = thin_border

        ws3.column_dimensions["A"].width = 25
        ws3.column_dimensions["B"].width = 18
        ws3.column_dimensions["C"].width = 16
        ws3.column_dimensions["D"].width = 18
        ws3.column_dimensions["E"].width = 14
        ws3.column_dimensions["F"].width = 30

        # ================================================================
        # Sheet 4: Audit Log
        # ================================================================
        ws4 = wb.create_sheet("لاود اعتبارسنجی")
        ws4.sheet_view.rightToLeft = True

        ws4.merge_cells("A1:F1")
        ws4["A1"] = f"لاگ حسابرسی: {election.title}"
        ws4["A1"].font = title_font
        ws4["A1"].alignment = center_align

        audit_headers = ["زمان", "نوع رویداد", "فاعل", "شناسه فابل", "جزئیات", "هش"]
        for col, header in enumerate(audit_headers, 1):
            cell = ws4.cell(row=3, column=col, value=header)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = center_align
            cell.border = thin_border

        audit_result = await session.execute(
            select(AuditLog)
            .where(AuditLog.election_id == election_id)
            .order_by(AuditLog.created_at)
        )

        for row_idx, log in enumerate(audit_result.scalars(), 4):
            ws4.cell(row=row_idx, column=1, value=log.created_at.isoformat()).alignment = center_align
            ws4.cell(row=row_idx, column=2, value=log.event_type).alignment = center_align
            ws4.cell(row=row_idx, column=3, value=f"{log.actor_type}:{log.actor_id}").alignment = center_align
            ws4.cell(row=row_idx, column=4, value=str(log.id)).alignment = center_align
            ws4.cell(row=row_idx, column=5, value=str(log.payload_json)).alignment = rtl_align
            ws4.cell(row=row_idx, column=6, value=log.hash[:16]).alignment = center_align
            for col in range(1, 7):
                ws4.cell(row=row_idx, column=col).border = thin_border

        ws4.column_dimensions["A"].width = 25
        ws4.column_dimensions["B"].width = 25
        ws4.column_dimensions["C"].width = 20
        ws4.column_dimensions["D"].width = 36
        ws4.column_dimensions["E"].width = 50
        ws4.column_dimensions["F"].width = 20

        # Save to bytes
        output = io.BytesIO()
        wb.save(output)
        output.seek(0)
        return output.read()

    finally:
        await session.close()


# ---------------------------------------------------------------------------
# Participation / Audit Excel Exports
# ---------------------------------------------------------------------------
_PARTICIPATION_STATE_LABELS = {
    "not_started": "شروع نشده",
    "logged_in": "وارد شده",
    "draft": "پیش‌نویس",
    "submitted": "ثبت شده",
    "blocked": "مسدود",
}


def _excel_styles() -> dict:
    """Shared styling for the participation and audit exports."""
    return {
        "header_font": Font(bold=True, size=12, color="FFFFFF"),
        "header_fill": PatternFill(start_color="007C91", end_color="007C91", fill_type="solid"),
        "title_font": Font(bold=True, size=14),
        "thin_border": Border(
            left=Side(style="thin"),
            right=Side(style="thin"),
            top=Side(style="thin"),
            bottom=Side(style="thin"),
        ),
        "center_align": Alignment(horizontal="center", vertical="center"),
        "rtl_align": Alignment(horizontal="right", vertical="center", readingOrder=2),
    }


def _write_title_block(ws, title: str, column_count: int, styles: dict) -> None:
    """Write the merged title row (A1) and report-date row (A2)."""
    last_column = get_column_letter(column_count)
    ws.merge_cells(f"A1:{last_column}1")
    ws["A1"] = title
    ws["A1"].font = styles["title_font"]
    ws["A1"].alignment = styles["center_align"]

    ws.merge_cells(f"A2:{last_column}2")
    ws["A2"] = f"تاریخ گزارش: {current_date_tehran()}"
    ws["A2"].alignment = styles["center_align"]


def _write_header_row(ws, headers: list[str], styles: dict, row: int = 3) -> None:
    """Write a styled header row (Persian, RTL sheet)."""
    for col, header in enumerate(headers, 1):
        cell = ws.cell(row=row, column=col, value=header)
        cell.font = styles["header_font"]
        cell.fill = styles["header_fill"]
        cell.alignment = styles["center_align"]
        cell.border = styles["thin_border"]


def _participation_state_label(state) -> str:
    """Human-readable Persian label for a participation state (raw value fallback)."""
    value = state.value if isinstance(state, ParticipationState) else (state or "not_started")
    return _PARTICIPATION_STATE_LABELS.get(value, str(value))


async def export_participation_excel(election_id: UUID) -> bytes:
    """Generate the participation workbook (one row per voter, RTL sheet).

    Columns: display name, mobile, national code, weight, participation state,
    submitted date, voted (بله/خیر). Ballot selections are never included.
    """
    session = create_session()
    try:
        election = await session.get(Election, election_id)
        if election is None:
            raise ValueError(f"Election {election_id} not found")

        styles = _excel_styles()
        wb = Workbook()

        ws = wb.active
        ws.title = "لیست مشارکت"
        ws.sheet_view.rightToLeft = True

        headers = [
            "نام نمایشی",
            "موبایل",
            "کد ملی",
            "وزن",
            "وضعیت مشارکت",
            "تاریخ ثبت رأی",
            "رأی داده",
        ]
        _write_title_block(ws, f"لیست مشارکت رأی‌دهندگان: {election.title}", len(headers), styles)
        _write_header_row(ws, headers, styles)

        # One row per voter, even when no participation row exists yet.
        rows = await session.execute(
            select(
                Voter.display_name,
                Voter.mobile_normalized,
                Voter.weight,
                Voter.extra_json,
                VoterParticipation.state,
                VoterParticipation.coarse_submitted_date,
            )
            .outerjoin(
                VoterParticipation,
                (VoterParticipation.voter_id == Voter.id)
                & (VoterParticipation.election_id == election_id),
            )
            .where(Voter.election_id == election_id)
            .order_by(Voter.created_at, Voter.display_name)
        )

        for row_idx, (
            display_name,
            mobile,
            weight,
            extra_json,
            state,
            submitted_date,
        ) in enumerate(rows, 4):
            extra = extra_json if isinstance(extra_json, dict) else {}
            national_code = extra.get("national_code")
            voted = state == ParticipationState.SUBMITTED

            values = [
                display_name,
                mobile,
                None if national_code is None else str(national_code),
                weight,
                _participation_state_label(state),
                submitted_date.isoformat() if submitted_date else "",
                "بله" if voted else "خیر",
            ]
            for col, value in enumerate(values, 1):
                cell = ws.cell(row=row_idx, column=col, value=value)
                cell.alignment = (
                    styles["rtl_align"] if col in (1, 5) else styles["center_align"]
                )
                cell.border = styles["thin_border"]

        column_widths = {"A": 30, "B": 18, "C": 16, "D": 10, "E": 18, "F": 16, "G": 12}
        for column, width in column_widths.items():
            ws.column_dimensions[column].width = width
        ws.freeze_panes = "A4"

        output = io.BytesIO()
        wb.save(output)
        return output.getvalue()

    finally:
        await session.close()


async def export_audit_excel(election_id: UUID) -> bytes:
    """Generate the audit-log workbook for one election (newest events first, RTL sheet).

    Columns: created_at (ISO 8601), actor, event type, payload (pretty JSON).
    Zero audit rows yields a workbook with the title block and headers only.
    """
    session = create_session()
    try:
        election = await session.get(Election, election_id)
        if election is None:
            raise ValueError(f"Election {election_id} not found")

        styles = _excel_styles()
        wb = Workbook()

        ws = wb.active
        ws.title = "لاگ حسابرسی"
        ws.sheet_view.rightToLeft = True

        headers = ["زمان", "فاعل", "نوع رویداد", "جزئیات (JSON)"]
        _write_title_block(ws, f"لاگ حسابرسی: {election.title}", len(headers), styles)
        _write_header_row(ws, headers, styles)

        rows = await session.execute(
            select(AuditLog)
            .where(AuditLog.election_id == election_id)
            .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        )

        # JSON payloads stay LTR (no RTL reading order) but wrap inside the cell.
        payload_align = Alignment(horizontal="left", vertical="top", wrap_text=True)
        top_center_align = Alignment(horizontal="center", vertical="top")

        for row_idx, log in enumerate(rows.scalars(), 4):
            actor = f"{log.actor_type}:{log.actor_id}" if log.actor_id else log.actor_type
            try:
                payload_text = json.dumps(
                    log.payload_json,
                    ensure_ascii=False,
                    indent=2,
                    sort_keys=True,
                    default=str,
                )
            except (TypeError, ValueError):
                payload_text = str(log.payload_json)
            # Excel cells are limited to 32,767 characters.
            if len(payload_text) > 32000:
                payload_text = payload_text[:31990] + "\n… (کوتاه شده)"

            created_at = log.created_at.isoformat() if log.created_at else ""

            ws.cell(row=row_idx, column=1, value=created_at).alignment = top_center_align
            ws.cell(row=row_idx, column=2, value=actor).alignment = top_center_align
            ws.cell(row=row_idx, column=3, value=log.event_type).alignment = top_center_align
            ws.cell(row=row_idx, column=4, value=payload_text).alignment = payload_align
            for col in range(1, 5):
                ws.cell(row=row_idx, column=col).border = styles["thin_border"]

            line_count = payload_text.count("\n") + 1
            if line_count > 1:
                ws.row_dimensions[row_idx].height = min(15 * line_count, 409)

        ws.column_dimensions["A"].width = 28
        ws.column_dimensions["B"].width = 30
        ws.column_dimensions["C"].width = 28
        ws.column_dimensions["D"].width = 80
        ws.freeze_panes = "A4"

        output = io.BytesIO()
        wb.save(output)
        return output.getvalue()

    finally:
        await session.close()


# ---------------------------------------------------------------------------
# PDF Export (using reportlab or weasyprint - placeholder for now)
# ---------------------------------------------------------------------------
async def export_results_pdf(election_id: UUID) -> bytes:
    """Generate PDF report (placeholder - requires reportlab/weasyprint)."""
    # For now, return a simple text-based PDF using reportlab
    # In production, use weasyprint with HTML template for Persian RTL support
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import cm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_RIGHT, TA_CENTER

    session = create_session()
    try:
        results = await compute_scores(election_id)
        election = await session.get(Election, election_id)

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=2*cm, leftMargin=2*cm, topMargin=2*cm, bottomMargin=2*cm)

        # Register Persian font (Vazirmatn) - path would need to be configured
        # pdfmetrics.registerFont(TTFont('Vazirmatn', '/path/to/Vazirmatn-Regular.ttf'))

        styles = getSampleStyleSheet()
        title_style = ParagraphStyle('PersianTitle', parent=styles['Title'], fontName='Helvetica', fontSize=16, alignment=TA_CENTER)
        rtl_style = ParagraphStyle('RTL', parent=styles['Normal'], fontName='Helvetica', fontSize=10, alignment=TA_RIGHT)
        center_style = ParagraphStyle('Center', parent=styles['Normal'], fontName='Helvetica', fontSize=10, alignment=TA_CENTER)

        story = []

        # Title
        story.append(Paragraph(f"گزارش رسمی نتایج انتخاب", title_style))
        story.append(Paragraph(f"{election.title}", title_style))
        story.append(Spacer(1, 12))
        story.append(Paragraph(f"تاریخ گزارش: {current_date_tehran()}", rtl_style))
        story.append(Paragraph(f"هش یکپارچگی: {election.finalized_hash or 'پیش از نهایی‌سازی'}", rtl_style))
        story.append(Spacer(1, 24))

        # Ranking table
        story.append(Paragraph("رتبه‌بندی کاندیداها", ParagraphStyle('Heading2', parent=styles['Heading2'], alignment=TA_RIGHT)))
        story.append(Spacer(1, 6))

        table_data = [["رتبه", "کاندیدا", "امتیاز", "تعداد رأی", "وضعیت"]]
        for c in results.candidates:
            is_winner = c.rank <= results.winners_cutoff_rank
            table_data.append([
                str(c.rank),
                c.candidate_name,
                str(c.score),
                str(c.voter_count),
                "برنده" if is_winner else "",
            ])

        table = Table(table_data, colWidths=[1.5*cm, 6*cm, 2*cm, 2*cm, 2*cm])
        table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#007C91')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'),
            ('FONTSIZE', (0, 0), (-1, -1), 10),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 12),
            ('BACKGROUND', (0, 1), (-1, -1), colors.beige),
            ('GRID', (0, 0), (-1, -1), 1, colors.black),
        ]))

        # Highlight winners
        for idx, c in enumerate(results.candidates):
            if c.rank <= results.winners_cutoff_rank:
                table.setStyle(TableStyle([
                    ('BACKGROUND', (0, idx+1), (-1, idx+1), colors.HexColor('#E8F5E9')),
                ]))

        story.append(table)
        story.append(Spacer(1, 24))

        # Participation
        story.append(Paragraph("آمار مشارکت", ParagraphStyle('Heading2', parent=styles['Heading2'], alignment=TA_RIGHT)))
        story.append(Spacer(1, 6))

        part_data = [
            ["شاخص", "مقدار"],
            ["کل رأی‌دهندگان", str(results.total_voters)],
            ["رأی‌دهندگان شرکت‌کننده", str(results.total_voted)],
            ["نرخ مشارکت", f"{results.total_voted / results.total_voters * 100:.1f}%" if results.total_voters > 0 else "0%"],
        ]

        part_table = Table(part_data, colWidths=[8*cm, 4*cm])
        part_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#007C91')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, -1), 'Helvetica'),
            ('FONTSIZE', (0, 0), (-1, -1), 10),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 12),
            ('BACKGROUND', (0, 1), (-1, -1), colors.beige),
            ('GRID', (0, 0), (-1, -1), 1, colors.black),
        ]))
        story.append(part_table)

        doc.build(story)
        buffer.seek(0)
        return buffer.read()

    finally:
        await session.close()