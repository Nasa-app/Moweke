"""La fecha de "hoy" para quien usa la app. El servidor corre en UTC: entre las 21:00 y las 24:00
de Chile en verano su date.today() ya es el dia siguiente, y el riego, la lluvia reciente y las
fechas de reportes se evaluaban un dia adelantado."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
    _SANTIAGO = ZoneInfo("America/Santiago")
except Exception:           # sin base de zonas horarias en el sistema (imagen minima): UTC-4 fijo
    _SANTIAGO = timezone(timedelta(hours=-4))


def hoy_local(lon: float | None = None, ahora_utc: datetime | None = None) -> date:
    """Fecha local. Sin longitud, o con una longitud de Chile, la de Santiago. Fuera de Chile, la
    hora solar aproximada del lugar (15 grados por hora): alcanza para saber que dia es."""
    ahora = ahora_utc or datetime.now(timezone.utc)
    if lon is None or -76.0 <= lon <= -66.0:
        return ahora.astimezone(_SANTIAGO).date()
    return (ahora + timedelta(hours=round(lon / 15.0))).date()
