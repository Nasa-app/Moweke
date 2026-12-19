import pandas as pd

from services import vocaciones as v

REGLAS = {
    "pastoreo_crecimiento": {"valor": {"tasa_max_kg_ms_ha_dia": 60, "t_base_c": 5, "t_optima_c": 15}},
    "pastoreo_ua": {"valor": {"peso_kg": 450}},
    "consumo_ms_bovino": {"valor": {"pct_pv": [2.0, 3.0]}},
}
CORTES = dict(v.CORTES_POR_DEFECTO)


def esp(nombre, puntaje, cats, apta=True, limitante="temperatura"):
    return {"especie": nombre, "puntaje": puntaje, "apta": apta, "categorias": cats, "factor_limitante": limitante}


def test_nivel_por_cortes():
    assert v.nivel(0.29, [0.3, 0.5, 0.7]) == "dificil"
    assert v.nivel(0.3, [0.3, 0.5, 0.7]) == "regular"
    assert v.nivel(0.69, [0.3, 0.5, 0.7]) == "bueno"
    assert v.nivel(0.7, [0.3, 0.5, 0.7]) == "muy_bueno"
    assert v.nivel(None, [0.3]) is None


def test_promedio_de_las_tres_mejores_aptas_y_las_que_faltan_cuentan_cero():
    ranking = [esp("papa", 0.9, ["roots/tubers"]), esp("trigo", 0.6, ["cereals & pseudocereals"]),
               esp("manzano", 0.95, ["fruits & nuts"]), esp("haba", 0.5, ["pulses (grain legumes)"], apta=False)]
    nota = v.nota_por_especies(ranking, None, v.VOCACIONES["cultivos"], CORTES["cortes_puntaje"])
    assert nota["especies"] == ["papa", "trigo"]          # la no apta y el frutal no cuentan
    assert nota["puntaje"] == 0.5                         # (0.9 + 0.6 + 0) / 3
    assert nota["nivel"] == "bueno"


def test_que_la_frena_es_el_limitante_que_mas_se_repite():
    top = [esp("a", 0.8, [], limitante="helada"), esp("b", 0.7, [], limitante="humedad"),
           esp("c", 0.6, [], limitante="helada")]
    assert v.limitante(top) == "helada"


def test_con_riego_solo_se_informa_si_sube_de_nivel():
    seco = [esp("papa", 0.4, ["roots/tubers"]), esp("trigo", 0.4, ["cereals & pseudocereals"]),
            esp("maiz", 0.4, ["cereals & pseudocereals"])]
    regado = [{**e, "puntaje": 0.8} for e in seco]
    nota = v.nota_por_especies(seco, regado, v.VOCACIONES["cultivos"], CORTES["cortes_puntaje"])
    assert nota["nivel"] == "regular" and nota["nivel_con_riego"] == "muy_bueno"
    igual = v.nota_por_especies(seco, seco, v.VOCACIONES["cultivos"], CORTES["cortes_puntaje"])
    assert igual["nivel_con_riego"] is None


def test_pasto_y_carga_de_un_ano_templado():
    dias = pd.date_range("2025-01-01", periods=365)
    clima = pd.DataFrame({"tmin": 10.0, "tmax": 20.0, "lluvia": 2.0}, index=dias)   # 15 °C: tasa maxima todo el ano
    produccion = v.produccion_pasto_anual(clima, None, REGLAS)
    assert produccion == 60 * 365
    # consumo medio 450 kg x 2,5 % = 11,25 kg/dia; 21 900 x 0,5 / (11,25 x 365) = 2,67 UA/ha
    assert v.carga_ua_ha(produccion, REGLAS, 0.5) == 2.67


def test_sin_un_ano_de_clima_no_hay_carga():
    clima = pd.DataFrame({"tmin": [10.0] * 100, "tmax": [20.0] * 100}, index=pd.date_range("2025-01-01", periods=100))
    assert v.produccion_pasto_anual(clima, None, REGLAS) is None
    assert v.carga_ua_ha(None, REGLAS, 0.5) is None


def test_ganado_manda_la_parte_mas_baja_y_dice_cuantos_animales():
    forraje = [esp(n, 0.8, ["forage/pasture"]) for n in ("ballica", "trebol", "festuca")]
    nota = v.nota_ganado(forraje, None, 0.3, 10.0, CORTES)
    assert nota["nivel_forraje"] == "muy_bueno" and nota["nivel_pasto"] == "regular"
    assert nota["nivel"] == "regular" and nota["frena"] == "pasto"
    assert nota["animales"] == 3


def test_ganado_sin_dato_de_pasto_queda_con_forrajeras():
    forraje = [esp(n, 0.6, ["forage/pasture"]) for n in ("ballica", "trebol", "festuca")]
    nota = v.nota_ganado(forraje, None, None, 10.0, CORTES)
    assert nota["nivel"] == "bueno" and nota["nivel_pasto"] is None and nota["animales"] is None


def test_cuatro_notas_ordenadas_y_marcadas_aproximadas():
    ranking = [esp("pino", 0.9, ["forest/wood"])] * 3 + [esp("papa", 0.2, ["roots/tubers"])]
    r = v.vocaciones(ranking, None, None, 5.0, CORTES, [])
    assert [n["vocacion"] for n in r["vocaciones"]][0] == "bosque"
    assert {n["vocacion"] for n in r["vocaciones"]} == {"cultivos", "frutales", "bosque", "ganado"}
    assert all(n["confianza"] == "aproximada" for n in r["vocaciones"])
    assert v.vocaciones(ranking, None, None, 5.0, CORTES, ["ph"])["vocaciones"][0]["confianza"] == "falta_informacion"
