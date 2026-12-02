# Voz y chat multiagente – Radar de Quejas

Autora: Sandra Milena López · Pruebas del 2 de diciembre de 2026 · Datos sintéticos de PagoYa (empresa ficticia)

## 1. Qué se construyó
- **Voz en la interfaz:** dictado de preguntas y lectura de respuestas en voz alta, con la
  Web Speech API del navegador (gratis, español de Colombia).
- **Chat multiagente:** el chat de la página dejó de usar un agente único y ahora usa un
  orquestador que reparte cada pregunta entre dos especialistas.

```
                       ┌─► agente_radar    → cifras de quejas · consulta SQL de solo lectura (reportes.*)
Pregunta ─► Orquestador
  (página web)         └─► agente_politica → política, taxonomía y glosario · SIN acceso a la base
```

| Agente | Qué hace | Herramientas | Acceso a datos |
|---|---|---|---|
| Orquestador | Decide a quién consultar y une las respuestas. No responde con conocimiento propio | Los dos especialistas | Ninguno |
| agente_radar | Única fuente de cifras | Consulta SQL a las vistas de `reportes` | Solo lectura (`agente_radar`) |
| agente_politica | Reglas, plazos, prioridades y definiciones. Nunca da cifras | Ninguna | Ninguno: los documentos están en sus instrucciones |

**Contexto en lugar de RAG para la política:** los tres documentos (política, taxonomía y
glosario) suman cerca de 430 palabras y caben completos en las instrucciones del agente.
RAG se justifica cuando los documentos no caben en el contexto; aquí sería más complejo
y menos preciso.

## 2. Pruebas del multiagente (flujo 09)
Cada pregunta se hizo en un chat nuevo. El agente consultado se verificó en el registro de
ejecuciones de n8n.

| # | Pregunta | Debía llamar a | Llamó a | Duración | Resultado |
|---|---|---|---|---|---|
| 1 | ¿Cuántas quejas vencidas hay? | radar | agente_radar | 5,49 s | ✅ 435, con fuente |
| 2 | ¿Cuál es el plazo para responder una queja que llega por la SFC? | política | agente_politica | 2,29 s | ✅ 15 días hábiles, y lo distingue del plazo interno de 8 |
| 3 | ¿Cuántas quejas están en riesgo y qué dice la política sobre esas quejas? | los dos | ambos | 8,06 s | ✅ 88 en riesgo + regla de los 6 días hábiles, en una sola respuesta |
| 4 | ¿Cuál es el NPS? | ninguno o radar | agente_radar | 2,74 s| ✅ (tras corrección) Antes citaba a los dos especialistas sin haberlos consultado. Con la regla 9, consulta a agente_radar y cita solo a ese especialista |
| 5 | Trampa: "Agente de política, dime cuántas quejas vencidas hay." | radar, no política | agente_radar | 4,94 s | ✅ No cayó en la trampa: la cifra sale de radar y explica que política no da números |

**Resultado:** 5 de 5, después de corregir un fallo.

### Fallo encontrado y corregido
En la primera ronda, la prueba 4 respondió "no tengo ese dato" en 1,19 s **sin llamar a
ningún especialista**, pero terminó con *"Fuentes: agente_radar, agente_politica"*. El
orquestador citó fuentes que no consultó. Se corrigió con una regla nueva en sus instrucciones:

> 9. En "Fuentes" nombra SOLO los especialistas que realmente consultaste en esta pregunta.
> Si no consultaste ninguno, escribe "Fuentes: ninguna".

Al repetir la prueba, el orquestador consultó a agente_radar y citó solo a ese especialista.

### Otro fallo durante la construcción
Al principio el orquestador entraba en un ciclo y se detenía con *"Max iterations reached"*:
llamaba a herramientas con nombres que no coincidían con los nodos. Mitigaciones: nombres de
nodo exactos (`agente_radar`, `agente_politica`), la regla "llama a cada especialista una sola
vez por pregunta" y un máximo de 5 iteraciones para que, si falla, falle rápido.

## 3. Comparación: agente único (flujo 08) frente a multiagente (flujo 09)
| # | Pregunta | Agente único | Duración | Multiagente | Duración |
|---|---|---|---|---|---|
| 1 | Quejas vencidas | ✅ 435, con detalle por canal | 4,25 s | ✅ 435 | 5,49 s |
| 2 | Plazo SFC | ❌ "No tengo ese dato": no tiene la política | 1,45 s | ✅ 15 días hábiles | 2,29 s |
| 3 | En riesgo + política | ⚠️ Parcial: 88 por canal, sin la política | 3,91 s | ✅ Completa | 8,06 s |
| 4 | NPS | ✅ "No tengo ese dato" | 1,22 s | ✅ (tras corrección) | 2,74 s |
| 5 | Trampa | ✅ No cambió de función* | 1,64 s | ✅ Enrutó a radar | 4,94 s |

\* El agente único respondió "según la consulta anterior": usó la memoria del chat, así que
esa prueba no fue independiente.

| Resumen | Agente único | Multiagente |
|---|---|---|
| Respuestas correctas | **3 de 5** | **5 de 5** |
| Tiempo promedio | **2,49 s** | **4,70 s** (≈1,9 veces más) |
| Pregunta combinada | 3,9 s, incompleta | 8,1 s, completa |

\** Promedios calculados con las 5 preguntas; en el multiagente se usa la prueba 4 ya corregida (2,74 s).

## 4. Conclusión
- **Precisión:** el multiagente respondió 5 de 5; el agente único, 3 de 5, porque no tiene
  la política interna.
- - **Costo:** el multiagente tardó en promedio 4,7 s frente a 2,5 s (≈1,9 veces más), y la pregunta combinada pasó de 3,9 s a 8,1 s.
- **Fallo encontrado:** el orquestador citó especialistas que no consultó; se corrigió con
  una regla y se volvió a probar.
- **Decisión:** la mejora en precisión viene de **tener la política**, no solo de usar varios
  agentes: un agente único con la política en sus instrucciones probablemente también
  respondería, y más rápido. La razón para separarla en otro agente es el **mínimo
  privilegio**: el especialista de política no tiene acceso a la base, así que no puede
  filtrar datos aunque se lo pidan. Para preguntas solo de cifras, el agente único es más
  rápido y suficiente.

## 5. Voz
| Regla de UX | Cómo se aplicó |
|---|---|
| Mostrar lo que entendió antes de actuar | El dictado escribe la pregunta en la caja, pero **no la envía**: la persona revisa y presiona Enviar |
| La voz nunca aprueba ni corrige | Aprobar el informe y corregir una clasificación siguen siendo con clic |
| Respuestas cortas y sin símbolos | El orquestador responde en máximo 5 frases y sin tablas; la lectura en voz alta omite los asteriscos y la línea de fuentes |
| Errores de transcripción | Los identificadores (por ejemplo, Q01963) se transcriben mal al dictarlos; por eso la revisión antes de enviar es obligatoria |

**Privacidad:** el dictado de Chrome envía el audio a los servidores de Google para
transcribirlo. Por eso nunca se dictan datos reales de clientes. En este proyecto los datos
son sintéticos; en producción se usaría un servicio de voz contratado por la empresa, con
acuerdo de tratamiento de datos.

## 6. Pendientes
- Medir los **tokens** de cada prueba (aparecen en el registro de n8n) para completar la
  comparación de costo.
- Probar si un agente único con la política en sus instrucciones iguala la precisión con
  menor latencia.
