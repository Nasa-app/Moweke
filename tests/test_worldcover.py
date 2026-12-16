"""Cliente WorldCover: nombre de cuadros, sin red."""
import cliente_worldcover as cw


def test_nombre_del_cuadro():
    assert cw._url_cuadro(-45, -75).endswith("ESA_WorldCover_10m_2021_v200_S45W075_Map.tif")
    assert cw._url_cuadro(0, 3).endswith("_N00E003_Map.tif")
    assert cw._url_cuadro(51, -9).endswith("_N51W009_Map.tif")


def test_cuadro_de_un_punto_de_chiloe(monkeypatch):
    pedidos = []

    def abre(url):
        pedidos.append(url)
        raise cw.RasterioIOError("no existe")

    monkeypatch.setattr(cw.rasterio, "open", abre)
    assert cw.leer_cobertura(-73.802, -42.502, -73.798, -42.498) == []
    assert len(pedidos) == 1 and "S45W075" in pedidos[0]
