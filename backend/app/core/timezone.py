from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, status


def resolve_timezone(tz: str | None) -> ZoneInfo:
    """Resolve an IANA timezone name (e.g. Asia/Kolkata) or raise HTTP 400."""
    if not tz or not tz.strip():
        return ZoneInfo("UTC")
    try:
        return ZoneInfo(tz.strip())
    except ZoneInfoNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid IANA timezone: '{tz}'.",
        ) from exc
