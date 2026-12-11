from datetime import date, datetime, timezone

from services.zona_horaria import hoy_local


def test_en_verano_a_las_23h_de_chile_el_servidor_en_utc_ya_esta_en_el_dia_siguiente():
    ahora = datetime(2026, 12, 11, 2, 30, tzinfo=timezone.utc)   # 23:30 del 10 de diciembre en Santiago (UTC-3)
    assert ahora.date() == date(2026, 12, 11)
    assert hoy_local(ahora_utc=ahora) == date(2026, 12, 10)


def test_en_invierno_el_corte_es_a_las_20h():
    assert hoy_local(ahora_utc=datetime(2026, 7, 11, 3, 30, tzinfo=timezone.utc)) == date(2026, 7, 10)


def test_fuera_de_chile_se_usa_la_hora_solar_del_lugar():
    ahora = datetime(2026, 12, 11, 2, 30, tzinfo=timezone.utc)
    assert hoy_local(lon=-100.0, ahora_utc=ahora) == date(2026, 12, 10)   # centro de EE.UU.: 19:50 del 10
    assert hoy_local(lon=10.0, ahora_utc=ahora) == date(2026, 12, 11)
