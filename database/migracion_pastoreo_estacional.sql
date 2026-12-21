-- Descanso de la pradera por estacion (services/motor_pastoreo.py). Sin esta fila el motor usa los mismos valores,
-- escritos en DESCANSO_POR_DEFECTO.
INSERT INTO regla_ganado (clave, valor, unidad, confianza, fuente, nota) VALUES
('pastoreo_descanso', '{"primavera": [18, 21], "verano": [40, 40], "otono": [35, 35], "invierno": [50, 60]}',
 'dias de descanso de la pradera por estacion: minimo y maximo', 'U',
 'INIA-INDAP, Boletin 368, Manual de manejo ovino (2017), cuadro 3.2',
 'Primavera e invierno coinciden con INIA Remehue, Cerco electrico y manejo de pastoreo en ovinos (2019): unos 20 y 60 dias. Verano y otono salen solo del boletin.')
ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, unidad = EXCLUDED.unidad,
  confianza = EXCLUDED.confianza, fuente = EXCLUDED.fuente, nota = EXCLUDED.nota;
