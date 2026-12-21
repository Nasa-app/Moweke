"""Respuestas de MET Norway armadas a mano: `horarios` pasos de 1 hora desde `inicio` (UTC) y despues `seis` pasos de
6 horas, con la temperatura que devuelve `temp(hora_utc)`, la misma lluvia por hora y el mismo simbolo."""
from datetime import datetime, timedelta, timezone


def crudo_metno(inicio="2026-12-21T00:00:00", horarios=60, seis=10, temp=lambda h: 10.0, rh=80.0, viento_ms=5.0,
                lluvia_h=0.5, simbolo="rain"):
    t = datetime.fromisoformat(inicio).replace(tzinfo=timezone.utc)
    serie = []
    for i in range(horarios + seis):
        uno = i < horarios
        hora = t + timedelta(hours=i) if uno else t + timedelta(hours=horarios + 6 * (i - horarios))
        datos = {"instant": {"details": {"air_temperature": temp(hora), "relative_humidity": rh, "wind_speed": viento_ms}}}
        seis_h = {"summary": {"symbol_code": simbolo},
                  "details": {"air_temperature_min": min(temp(hora + timedelta(hours=k)) for k in range(6)),
                              "air_temperature_max": max(temp(hora + timedelta(hours=k)) for k in range(6)),
                              "precipitation_amount": lluvia_h * 6}}
        if uno:
            datos["next_1_hours"] = {"summary": {"symbol_code": simbolo}, "details": {"precipitation_amount": lluvia_h}}
        datos["next_6_hours"] = seis_h
        serie.append({"time": hora.strftime("%Y-%m-%dT%H:%M:%SZ"), "data": datos})
    return {"properties": {"timeseries": serie}}
