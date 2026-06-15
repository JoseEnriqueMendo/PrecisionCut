# PrecisionCut Studio — Plan de Implementación

> **INSTRUCCIONES PARA LA IA**
>
> Este documento es la fuente de verdad del proyecto PrecisionCut Studio.
> - Lee este archivo **antes de comenzar cualquier tarea** para entender el contexto y el avance actual.
> - Al completar una fase o sub-tarea, **actualiza este archivo**: marca el checkbox (`[x]`), actualiza el estado de la fase y añade notas de implementación si algo fue diferente a lo planeado.
> - Si una decisión técnica cambia (librería, arquitectura, enfoque), documéntala en la sección **Notas de Decisiones Técnicas** de la fase correspondiente.
> - El estado general del proyecto se refleja en la sección **Estado Actual** al inicio.
> - No inicies una fase nueva sin marcar la anterior como completada o documentar por qué se saltó.

---

## Estado Actual

| Fase | Nombre | Estado |
|------|--------|--------|
| 0 | Setup & Scaffolding | ✅ Completado |
| 1 | Infraestructura Core | ✅ Completado |
| 2 | Apertura de Video & Proxy | ✅ Completado |
| 3 | Reproductor & Controles | ✅ Completado |
| 4 | Timeline & Waveform | ✅ Completado |
| 5 | Sistema de Segmentos | ✅ Completado |
| 6 | Guardado de Proyecto | ✅ Completado |
| 7 | Motor de exportación | ✅ Completado |
| 8 | Cola de Trabajos & GPU | ✅ Completado |
| 9 | Monitoreo & Performance | ✅ Completado |
| 10 | Funciones Avanzadas & Polish | ✅ Completado |

**Leyenda:** ⬜ Pendiente · 🔄 En Progreso · ✅ Completado · ⚠️ Bloqueado

---

## Contexto del Proyecto

**Nombre:** PrecisionCut Studio  
**Objetivo:** Aplicación de escritorio profesional para corte y exportación de video con precisión absoluta de frame. Alternativa superior a LosslessCut.  
**Directorio raíz:** `c:\Users\Pc\Desktop\PrecisionCut`

### Restricciones críticas (nunca violar)
- **NO** usar `-c copy` como método principal de exportación
- **NO** cortes por keyframe
- **NO** cargar archivos en RAM
- **NO** generar audio desincronizado, frames repetidos ni desplazamiento temporal
- La exportación **SIEMPRE** usa `filter_complex` con `trim/atrim + concat`

### Stack tecnológico
| Capa | Tecnología |
|------|-----------|
| Desktop | Electron (última versión estable) |
| Frontend | React 19, TypeScript, TailwindCSS, shadcn/ui, Framer Motion |
| Estado | Zustand, TanStack Query |
| Backend | Python 3.12+, FastAPI |
| Media | FFmpeg, FFprobe, Video.js |
| Comunicación | Electron IPC + HTTP (Frontend ↔ FastAPI) |

---

## Estructura de Directorios Target

```
PrecisionCut/
├── src/
│   ├── frontend/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── hooks/
│   │   ├── stores/
│   │   ├── layouts/
│   │   └── services/
│   ├── backend/
│   │   ├── api/
│   │   ├── ffmpeg/
│   │   ├── export/
│   │   ├── analysis/
│   │   └── jobs/
│   ├── electron/
│   │   ├── main/
│   │   ├── preload/
│   │   └── ipc/
│   └── shared/
│       └── types/
├── PLAN.md
├── package.json
├── vite.config.ts
├── electron-builder.config.ts
├── tsconfig.json
├── tailwind.config.ts
└── requirements.txt
```

---

## Fase 0 — Setup & Scaffolding

**Estado:** ⬜ Pendiente  
**Objetivo:** Proyecto base funcional con todos los toolings configurados.

### 0.1 Inicialización del proyecto
- [x] Crear `package.json` con scripts de dev, build y start
- [x] Configurar Electron con Vite (`electron-vite`)
- [x] Configurar TypeScript (`tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`)
- [x] Configurar TailwindCSS v3 + PostCSS
- [x] Instalar shadcn/ui (estructura manual + `components.json`)
- [x] Instalar Framer Motion
- [x] Instalar Zustand
- [x] Instalar TanStack Query

### 0.2 Backend Python
- [x] Crear `requirements.txt` con: `fastapi`, `uvicorn`, `ffmpeg-python`, `aiofiles`, `psutil`, `pydantic`
- [x] Crear `src/backend/main.py` con FastAPI app base y lifespan
- [x] Configurar CORS para comunicación con Electron renderer
- [x] Crear endpoint de health check `GET /health`
- [x] Electron lanza el backend Python como proceso hijo al iniciar

### 0.3 Electron base
- [x] Crear `src/electron/main/index.ts` (BrowserWindow, menú, ciclo de vida)
- [x] Crear `src/electron/preload/index.ts` (contextBridge expuesto)
- [x] Crear `src/electron/ipc/handlers.ts` (registro de handlers IPC)
- [x] Electron lanza el backend Python como proceso hijo al iniciar
- [x] Electron mata el backend Python al cerrar (`will-quit` + `window-all-closed`)

### 0.4 Frontend base
- [x] Crear `src/frontend/App.tsx` con routing por estado de video
- [x] Crear tema dark global (CSS variables + Tailwind)
- [x] Verificar que Electron carga el frontend correctamente ✓

### 0.5 Shared types
- [x] Crear `src/shared/types/index.ts` con interfaces base:
  `VideoFile`, `Segment`, `Project`, `ExportJob`, `SystemStats`, `IpcChannel`, `RecentFile`

### Notas de Decisiones Técnicas — Fase 0

**`ELECTRON_RUN_AS_NODE=1` — bug crítico al desarrollar dentro de Claude Code / VS Code**
Claude Code y VS Code son apps Electron que inyectan `ELECTRON_RUN_AS_NODE=1` en el ambiente de sus terminales. Cuando se ejecuta `npm run dev` desde ese terminal, esta variable se hereda y hace que Electron corra en modo Node.js puro (sin APIs de Electron: `process.type=undefined`, `require('electron')` carga el paquete npm en lugar del built-in).
**Solución:** `scripts/dev.js` — Node.js script que hace `delete process.env.ELECTRON_RUN_AS_NODE` antes de invocar electron-vite. El `npm run dev` llama a este script. También se filtra del env de procesos hijos en `main/index.ts`.

**TailwindCSS v3 en lugar de v4:** shadcn/ui tiene mejor soporte con v3. Se puede migrar a v4 en el futuro.

**Python 3.9.13 en lugar de 3.12+:** Python 3.9 disponible. Se usa sintaxis compatible. No hay diferencias funcionales para el stack del backend.

**`components.json` creado manualmente:** shadcn/ui components se agregarán via `npx shadcn-ui@latest add <component>` según se necesiten en fases posteriores.

---

## Fase 1 — Infraestructura Core

**Estado:** ✅ Completado  
**Dependencia:** Fase 0 completada  
**Objetivo:** Comunicación IPC y HTTP funcionando. Capa de servicios del frontend lista.

### 1.1 Electron IPC Bridge
- [x] Definir contrato IPC completo en `src/electron/ipc/channels.ts`
- [x] Implementar `ipcMain.handle` para: abrir archivo, proyecto, recientes, openFolder
- [x] Implementar `contextBridge` en preload con métodos tipados para todos los canales
- [x] Crear hook `useIPC()` en `src/frontend/hooks/useIPC.ts`

### 1.2 Servicio HTTP Frontend → FastAPI
- [x] `src/frontend/services/api.ts` con cliente HTTP base (fetch, tipado)
- [x] Base URL dinámica desde el bridge de Electron (`window.electron.backendUrl`)
- [x] Funciones tipadas para: probe, proxy, export, jobs, system
- [x] `useBackendStatus` y `useSystemStats` con TanStack Query (refetch automático)
- [x] AppHeader muestra CPU%, RAM y estado del backend en tiempo real

### 1.3 Backend — Estructura de rutas FastAPI
- [x] Router `video.py` — probe + proxy
- [x] Router `export.py` — start/monitor/cancel jobs con SSE
- [x] Router `jobs.py` — listado y stats de la cola
- [x] Router `system.py` — CPU/RAM stats + SSE stream + detección GPU
- [x] Todos los routers registrados en `main.py` — verificado: 200 OK en los 5 endpoints

### 1.4 FFmpeg wrapper
- [x] `ffmpeg/probe.py` — extracción completa de metadata con ffprobe
- [x] `ffmpeg/runner.py` — ejecutor sync y async con captura de stderr
- [x] `ffmpeg/progress.py` — parser de bloques key=value, estimación ETA y %
- [x] Detección de binarios ffmpeg/ffprobe via `shutil.which`

### Notas de Decisiones Técnicas — Fase 1

**Motor de exportación construido en Fase 1:** `export/engine.py` y `jobs/queue.py` se crearon aquí (aunque son parte de la Fase 7 del plan) porque eran necesarios para que los routers de export compilen. La Fase 7 añadirá el diálogo UI y la integración completa.

**`useIPC` como null-safe wrapper:** Permite usar el código del renderer en un browser normal (tests/Storybook) sin crashear si `window.electron` no existe.

---

## Fase 2 — Apertura de Video & Proxy

**Estado:** ✅ Completado  
**Dependencia:** Fase 1 completada  
**Objetivo:** El usuario puede abrir un video, ver su metadata y se genera un proxy automáticamente.

### 2.1 Apertura de archivo
- [x] Implementar File Picker via Electron `dialog.showOpenDialog`
- [x] Implementar Drag & Drop en la zona de preview (evento `drop` sobre el renderer)
- [x] Implementar historial de archivos recientes (JSON en `userData/recent.json`)
- [x] Pantalla de bienvenida con las 3 opciones (drag, pick, recientes)
- [x] Componente `RecentFiles.tsx` — lista, timeago, clear button

### 2.2 Extracción de metadata (FFprobe)
- [x] Endpoint `POST /video/probe` que recibe path y retorna metadata completa
- [x] Extraer: duración, FPS, codec video, codec audio, resolución, bitrate, tamaño
- [x] Detectar múltiples streams de audio (campo `streams[]`)
- [x] Retornar en la interfaz `VideoMetadata` definida en shared/types

### 2.3 Generación de Proxy
- [x] Endpoint `POST /video/proxy` — async, retorna `task_id` inmediatamente
- [x] Proxy target: `1280x720`, codec `H264`, `crf 23`, `preset fast`, `faststart`
- [x] Proxy en `%TEMP%/precisioncut_proxies/` — nunca en RAM
- [x] SSE stream `GET /video/proxy/{task_id}/progress` — progreso en tiempo real
- [x] Cache de proxies: si ya existe para ese hash de path, se retorna `cached: true`
- [x] Tarea asyncio con referencia almacenada en `_proxy_tasks` para prevenir GC

### 2.4 Store de video (Zustand)
- [x] `src/frontend/stores/videoStore.ts` — estado completo
- [x] Estado: `{ file, isLoadingMetadata, isGeneratingProxy, proxyProgress, proxyTaskId }`
- [x] Acciones: `openFile`, `setMetadata`, `setProxyTask`, `setProxyProgress`, `setProxyReady`, `setProxyError`, `clearVideo`

### 2.5 Display de metadata en UI
- [x] `VideoInfoPanel.tsx` — codec, resolución, FPS, duración, bitrate, audio codec, tamaño
- [x] Barra de progreso animada para generación del proxy (amber → green al completar)
- [x] Hook `useProxyProgress.ts` — subscribe a SSE stream del task_id activo
- [x] `MainLayout.tsx` activa `useProxyProgress()` siempre que el editor está montado

### Notas de Decisiones Técnicas — Fase 2

**Proxy async con SSE en lugar de WebSocket:** Se usó SSE (`StreamingResponse`) porque es unidireccional (backend → frontend) y más simple para este caso. No hay necesidad de bidireccionalidad en el progreso del proxy.

**`proxyTaskId` en el store en lugar de un hook separado:** El task_id se almacena en Zustand para que cualquier componente pueda suscribirse al progreso sin prop drilling.

**Hash MD5 del path como task_id y nombre de archivo proxy:** Garantiza idempotencia — el mismo archivo siempre genera el mismo proxy path, permitiendo cache efectivo.

**`useProxyProgress` montado en MainLayout (no en VideoInfoPanel):** Así el SSE se mantiene activo aunque VideoInfoPanel se oculte o remonte.

---

## Fase 3 — Reproductor & Controles de Transporte

**Estado:** ⬜ Pendiente  
**Dependencia:** Fase 2 completada  
**Objetivo:** Video reproduce con precisión de frame. Controles de transporte completos.

### 3.1 Integración Video.js
- [x] Instalar `video.js` y `@types/video.js`
- [x] Crear componente `VideoPlayer.tsx` que encapsule Video.js
- [x] Cargar el proxy como fuente del player (via `player.src()` cuando `proxyReady` cambia a true)
- [x] Deshabilitar controles nativos de Video.js (`controls: false`, ocultar BigPlayButton)
- [x] Player creado imperativa­mente dentro de `useEffect` sobre un `<div>` container ref

### 3.2 Precisión de Frame
- [x] Calcular duración de frame: `frameDuration = 1 / fps`
- [x] Implementar `nextFrame(fps)`: `seekTo(currentTime + 1/fps)`
- [x] Implementar `prevFrame(fps)`: `seekTo(max(currentTime - 1/fps, 0))`
- [x] `seekToFrame` implícito via `seekTo(frame * frameDuration)` (accessible desde store)
- [x] Sincronizar tiempo del player con playerStore via eventos `timeupdate`/`durationchange`

### 3.3 Controles de Transporte
- [x] Crear componente `TransportControls.tsx`
- [x] Botón Play/Pause (Space)
- [x] Botón Frame Anterior (`,`)
- [x] Botón Frame Siguiente (`.`)
- [x] Botón Ir al Inicio (`Home`)
- [x] Botón Ir al Final (`End`)
- [x] Slider de volumen + botón mute
- [x] Display de tiempo actual `HH:MM:SS.mmm`
- [x] Display de tiempo total
- [x] Display de frame número actual / total frames
- [x] Selector de velocidad de reproducción (0.25×, 0.5×, 1×, 1.5×, 2×)
- [x] Indicador PROXY (amber) cuando se edita sobre proxy

### 3.4 Atajos de teclado globales
- [x] Crear hook `useKeyboardShortcuts()` montado en MainLayout
- [x] `Space` → Play/Pause
- [x] `,` / `ArrowLeft` → Frame anterior
- [x] `.` / `ArrowRight` → Frame siguiente
- [x] `J` → 0.5× velocidad
- [x] `K` → Pause
- [x] `L` → 2× velocidad
- [x] `Home` → Ir al inicio
- [x] `End` → Ir al final
- [x] Shortcuts bloqueados cuando foco está en INPUT/TEXTAREA/SELECT
- [x] `I` / `O` → Marcar in/out (Fase 5 ✅)
- [x] `Ctrl+S` / `Ctrl+Shift+S` → Guardar / Guardar como (Fase 6 ✅)
- [x] `?` → Overlay de ayuda (Fase 10)

### 3.5 Display de información del reproductor
- [x] Indicador PROXY en barra de transporte
- [x] Frame actual / total frames en barra de transporte
- [x] Metadata (codec, resolución, FPS) ya en VideoInfoPanel (Fase 2)

### Notas de Decisiones Técnicas — Fase 3

**`playerStore` con `_api` ref interno:** En lugar de prop-drilling un ref del player, se registra un objeto `PlayerAPI` en Zustand cuando el player se monta. Cualquier componente (TransportControls, shortcuts) puede llamar comandos del player sin acceso directo al player.

**`fill: true` en lugar de `fluid: true`:** `fill` hace que el player llene el contenedor flex sin imponer un ratio fijo. El `<video>` interno usa `object-fit: contain` por defecto, manteniendo el aspecto del video.

**Video.js inicializado con `useEffect(fn, [])` con refs estables:** Los callbacks de sincronización (syncTime, etc.) se leen desde un ref actualizado en cada render, evitando que el effect se re-ejecute y que el player se destruya/recree por cambios de referencia en el store.

**Fuente cargada en effect separado con dep `[file?.proxyReady, file?.proxyPath]`:** Permite recargar la fuente si el usuario abre otro archivo o el proxy se regenera, sin recrear el player.

---

## Fase 4 — Timeline & Waveform

**Estado:** ⬜ Pendiente  
**Dependencia:** Fase 3 completada  
**Objetivo:** Timeline profesional y waveform de audio funcionando con zoom y scroll fluido.

### 4.1 Waveform
- [x] Endpoint `POST /video/waveform` — usa FFmpeg `showwavespic` filter para generar PNG 4000×100px
- [x] PNG guardado en `%TEMP%/precisioncut_waveforms/` keyed by MD5 hash del path → cache automático
- [x] `has_audio: false` devuelto graciosamente si el archivo no tiene pista de audio
- [x] `useWaveform.ts` hook montado en MainLayout — llama al endpoint cuando se abre un archivo
- [x] Waveform PNG posicionado con CSS (`left: -scrollPx, width: totalPx`) → zoom sin redibujado

### 4.2 Timeline Canvas
- [x] `Timeline.tsx` — Canvas ruler con HiDPI (devicePixelRatio), adaptive time labels
- [x] Ruler: major ticks + labels + minor ticks, adaptive interval (0.04s a 3600s)
- [x] Playhead: div overlay full-height con caret triangular en la parte superior
- [x] Click en cualquier track → seek a esa posición
- [x] Drag (mousedown+move) → seek en tiempo real
- [x] Pista de thumbnails con `<img>` absolutamente posicionadas

### 4.3 Zoom y Scroll
- [x] `Ctrl+Scroll` → zoom centrado en la posición del mouse
- [x] Scroll liso (sin Ctrl) → scroll horizontal de la timeline
- [x] `timelineStore.ts`: `{ zoomLevel, scrollOffset }` en Zustand
- [x] Zoom: MIN=1px/s (videos de horas), MAX=10000px/s (nivel de frame)
- [x] Auto-scroll durante reproducción: cuando el playhead llega al 85% del ancho, scroll suave
- [x] Botones: Zoom In, Zoom Out, Fit to Window (ajusta para ver el video completo)
- [x] `fitToWindow`: al abrir un archivo, auto-ajusta zoom para que quepa en el panel

### 4.4 Marcadores y Snapping
- [x] Snapping a segmentos (Fase 5)
- [x] Marcadores manuales (Fase 10)
- [x] Región I/O visible en la timeline (Fase 5 la añadirá)

### 4.5 Miniaturas (Thumbnails)
- [x] Endpoint `GET /video/thumbnail?path=...&time=...` — extrae frame con FFmpeg, sirve como JPEG via FastAPI
- [x] Cache en `%TEMP%/precisioncut_thumbs/` por hash+time_ms
- [x] Thumbnails lazy calculados para el rango visible: intervalo dinámico ~200px aparte
- [x] `<img src="http://localhost:8765/video/thumbnail?...">` — el browser cachea por URL

### Notas de Decisiones Técnicas — Fase 4

**`showwavespic` PNG en lugar de datos raw PCM:** Genera el waveform completo como imagen directamente en FFmpeg. La imagen se escala con CSS (`width: totalPx`) para soportar zoom sin datos extra. Para zoom muy extremo la imagen se pixela ligeramente — aceptable para Phase 4. Se puede mejorar con datos raw en Phase 9.

**Waveform servido via `file://` (no FastAPI):** El PNG se guarda en disco y el renderer lo carga con `file:///path`. Evita tráfico HTTP innecesario. Los thumbnails sí van por HTTP (FastAPI `FileResponse`) para aprovechar el caché del browser.

**Ruler en Canvas (HiDPI aware):** El canvas escala con `devicePixelRatio` para texto nítido en pantallas Retina. El ruler usa coordenadas lógicas (CSS pixels) y escala el context internamente.

**Playhead como div, no dibujado en Canvas:** El playhead se actualiza a ~30fps durante reproducción. Un div posicionado con CSS es más eficiente que redibujarlo en canvas cada frame.

**Auto-scroll via ref para evitar dependencia circular:** El effect de auto-scroll lee `scrollOffset` desde un `useRef` (no desde deps) para evitar que `setScroll` dispare el effect nuevamente al cambiar `scrollOffset`.

---

## Fase 5 — Sistema de Segmentos

**Estado:** ✅ Completado  
**Dependencia:** Fase 3 completada (puede ir en paralelo con Fase 4)  
**Objetivo:** El usuario puede crear, editar, reordenar y eliminar segmentos con precisión de frame.

### 5.1 Modelo de datos
- [x] Interface `Segment` ya definida en `shared/types` (id, start, end, name?, color?, locked?)
- [x] `src/frontend/stores/segmentStore.ts` — Zustand con history past/future para undo/redo
- [x] Estado: `{ segments, selectedId, inPoint, outPoint, _past, _future }`
- [x] `_liveUpdateSegment` + `_beginDrag` para drag de handles sin contaminar historial

### 5.2 Creación de segmentos
- [x] `I` → `setInPoint(currentTime)` via `useKeyboardShortcuts`
- [x] `O` → `setOutPoint(currentTime)` via `useKeyboardShortcuts`
- [x] Botón "+ Segment" en TransportControls Row 2 (habilitado cuando I/O válidos)
- [x] Botón "+ Add Segment" en SegmentTable (cuando lista vacía o al final de la lista)
- [x] Validación: `end > start`, duración mínima 1 frame
- [x] Auto-nombre: "Segment 1", "Segment 2", …; paleta de colores cíclica
- [x] Región I/O visible en la timeline (overlay semitransparente brand purple)
- [x] Marcadores I (verde) y O (ámbar) con línea vertical + label en ruler

### 5.3 Tabla de Segmentos
- [x] `SegmentTable.tsx` en el panel lateral (reemplaza placeholder)
- [x] Muestra: grip handle, índice, color dot, nombre, acciones en hover
- [x] Segunda línea por fila: `start → end  duración`
- [x] Acciones por fila: Go-to (ChevronRight), Duplicate (Copy), Delete (Trash2)
- [x] Click en fila → selecciona segmento; Go-to → seek al inicio
- [x] Selección de fila activa (highlight `bg-accent/60`)
- [x] Drag & Drop HTML5 para reordenar segmentos (sin librería externa)
- [x] Doble click en nombre → edición inline con input; Enter/Blur para confirmar

### 5.4 Edición de segmentos
- [x] Edición inline de nombre en SegmentTable (doble click)
- [x] Handles de arrastre en la timeline (left/right edge, 12px, cursor ew-resize)
- [x] `_beginDrag` guarda snapshot antes del drag; `_liveUpdateSegment` durante drag
- [x] Dividir segmento en playhead: tecla `X` o botón Split (✂) en SegmentTable header y TransportControls

### 5.5 Operaciones de segmentos
- [x] `Delete`/`Backspace` → elimina segmento seleccionado
- [x] Duplicar (botón por fila en SegmentTable)
- [x] Undo (`Ctrl+Z`) / Redo (`Ctrl+Y` o `Ctrl+Shift+Z`) — 50 pasos máximo
- [x] Botones Undo/Redo en header de SegmentTable con indicador disabled
- [x] Reset automático de segmentos al abrir un nuevo archivo

### Notas de Decisiones Técnicas — Fase 5

**`_past`/`_future` vs índice lineal:** Se usa dos arrays (pasado/futuro). En cada acción, el estado pre-mutación se apila en `_past` y `_future` se vacía. Undo: saca de `_past`, empuja actual a `_future`. Redo: inverso. Máximo 50 snapshots en `_past`.

**`_beginDrag` + `_liveUpdateSegment`:** El drag de handles llama `_beginDrag` una sola vez al inicio (snapshot pre-drag a `_past`, vacía `_future`). Durante el drag, `_liveUpdateSegment` actualiza segments sin tocar el historial. Al soltar, la historia ya tiene el estado pre-drag, permitiendo un solo Ctrl+Z para revertir todo el drag.

**Colores de segmento:** Paleta fija de 7 colores cíclicos (`violet, blue, emerald, amber, red, cyan, pink`). El color se asigna según `segments.length % 7` al momento de crear. Se puede editar vía `updateSegment`.

**Reset en MainLayout:** `useEffect(() => resetSegments(), [filePath])` en MainLayout. Resetea segments, selectedId, inPoint, outPoint y el historial cuando cambia el archivo.

**Handles en Timeline:** Dos capas `z-10` con `pointer-events-none` en el container. Los handles individuales tienen `pointer-events-auto` con `stopPropagation` en `onMouseDown` para evitar que el seek del container se dispare. `handleDragRef` es un ref (no estado) para no causar re-renders durante el drag.

---

## Fase 6 — Guardado de Proyecto

**Estado:** ✅ Completada  
**Dependencia:** Fase 5 completada  
**Objetivo:** El proyecto se guarda y carga en formato `.pcs` JSON.

### 6.1 Formato `.pcs`
- [x] Definir schema JSON del proyecto:
  ```json
  {
    "version": "1.0",
    "created": "ISO-8601",
    "updated": "ISO-8601",
    "video": {
      "path": "/abs/path/to/video.mkv",
      "proxy": "/abs/path/to/proxy.mp4",
      "metadata": {}
    },
    "segments": [],
    "timeline": {
      "zoomLevel": 1,
      "scrollOffset": 0
    },
    "settings": {}
  }
  ```
- [x] Implementar serialización/deserialización tipada

### 6.2 Guardar proyecto
- [x] `Ctrl+S` → guardar (si ya tiene path, sobreescribir; si no, Save As)
- [x] `Ctrl+Shift+S` → Save As (dialog de archivo)
- [x] Electron IPC handler para escribir archivo `.pcs`
- [x] Indicador de "cambios sin guardar" en el título de la ventana (`•`)
- [x] Auto-guardado opcional cada 5 minutos

### 6.3 Cargar proyecto
- [x] `Ctrl+O` → abrir proyecto `.pcs`
- [x] Verificar que el video original sigue existiendo
- [x] Si el video no existe, mostrar dialog para relocalizarlo
- [x] Restaurar estado: segmentos, zoom, scroll, posición del playhead

### 6.4 Historial de recientes
- [x] Guardar últimos 10 proyectos abiertos (video + proyecto)
- [x] Mostrar en pantalla de bienvenida con soporte para tipo `project`

### Notas de Decisiones Técnicas — Fase 6

**Schema en `src/shared/project/`:** `ProjectDocument` (formato en disco con `video.path/proxy/metadata`) + `project.schema.json` (JSON Schema draft-07). Runtime usa `Project` con `VideoFile`; `serializeProject` / `deserializeProjectData` convierten entre ambos con validación.

**`isApplyingProject` flag:** Set before `openFile()` so `MainLayout`'s `resetSegments` effect is suppressed when loading a project. Cleared via `setTimeout(0)` after effects have run.

**`pendingSeekTime`:** Video player reports `duration = 0` until the proxy loads. The seek is queued in `pendingSeekTime` and consumed in a `useEffect([duration])` in `useProject`.

**Timeline restore via `setTimeout(0)`:** `useWaveform` resets zoom/scroll when a new file loads. Restoring timeline state in a deferred callback runs after `useWaveform`'s effect, winning the race.

**Proxy relocation:** On project load, if the saved proxy path still exists (`file:exists` IPC) it is reused directly. Otherwise a new proxy is generated transparently.

---

## Fase 7 — Motor de Exportación

**Estado:** ✅ Completado  
**Dependencia:** Fase 5 completada  
**Objetivo:** Exportación frame-perfect usando `filter_complex` con `trim/atrim + concat`.

### 7.1 Generador de filter_complex
- [x] Crear `src/backend/export/filter_builder.py`
- [x] Función `build_filter_complex(segments: list[Segment]) -> str`
- [x] Para cada segmento N:
  ```
  [0:v]trim=start={start}:end={end},setpts=PTS-STARTPTS[vN];
  [0:a]atrim=start={start}:end={end},asetpts=PTS-STARTPTS[aN];
  ```
- [x] Concat final:
  ```
  [v0][a0][v1][a1]...[vN][aN]concat=n={N}:v=1:a=1[v][a]
  ```
- [x] Manejar múltiples streams de audio
- [x] Tests unitarios del generador (input → output esperado)

### 7.2 Endpoint de exportación
- [x] `POST /export/start` — inicia exportación, retorna `job_id`
- [x] `GET /export/{job_id}/progress` — retorna progreso (SSE o polling)
- [x] `DELETE /export/{job_id}` — cancela exportación
- [x] Usar el archivo **original** (no el proxy) para exportar

### 7.3 Comandos FFmpeg de exportación
- [x] Construir comando completo con `-filter_complex` y `-map "[v]" -map "[a]"`
- [x] Sin `-c copy`
- [x] Con encoder seleccionado (ver Fase 8 para GPU)
- [x] Con preset y CQ seleccionados
- [x] Output path definido por el usuario

### 7.4 Diálogo de exportación
- [x] Crear componente `ExportDialog.tsx`
- [x] Selección de path de salida
- [x] Selección de formato (MP4, MKV, MOV)
- [x] Selección de codec (H264, HEVC, AV1)
- [x] Selección de perfil de calidad (Máxima, Balanceado, Alta Velocidad)
- [x] Previsualización del comando FFmpeg generado (modo avanzado)
- [x] Botón "Iniciar Exportación"

### 7.5 Perfiles de calidad
- [x] Definir en `src/backend/export/profiles.py`:
  - **Máxima Calidad:** `preset=p7, cq=18`
  - **Balanceado:** `preset=p5, cq=23`
  - **Alta Velocidad:** `preset=p1, cq=28`
- [x] Perfiles adaptados según encoder disponible (nvenc, amf, qsv, software)

### Notas de Decisiones Técnicas — Fase 7

**`filter_builder.py` separado de `engine.py`:** El generador es puro (sin I/O) y testeable. `engine.py` orquesta probe, comando FFmpeg y ejecución async.

**Multi-audio:** Con N pistas de audio, cada pista tiene su cadena `atrim` + `concat` independiente mapeada como `[out_a0]`, `[out_a1]`, etc. Una sola pista usa el concat interleaved estándar `[v][a]`.

**`POST /export/preview`:** El diálogo avanzado obtiene el comando exacto del backend (misma lógica que `/start`) para evitar duplicar reglas en el frontend.

**Fuente original:** `ExportDialog` usa `file.path` (video original), nunca `proxyPath`. El badge PROXY en transporte ya indica que la edición es sobre proxy.

**Detección GPU en Fase 7:** Reutiliza `GET /system/gpu` existente; la detección dedicada `gpu_detector.py` queda para Fase 8.

---

## Fase 8 — Cola de Trabajos & Detección de GPU

**Estado:** ✅ Completado  
**Dependencia:** Fase 7 completada  
**Objetivo:** Múltiples exportaciones en cola. GPU detectada y usada automáticamente.

### 8.1 Detección de GPU
- [x] Crear `src/backend/ffmpeg/gpu_detector.py`
- [x] Detectar NVIDIA: intentar encoder `hevc_nvenc`, si falla → no disponible
- [x] Detectar AMD: intentar encoder `hevc_amf`
- [x] Detectar Intel: intentar encoder `hevc_qsv`
- [x] Fallback: encoders software `libx265`, `libx264`, `libaom-av1`
- [x] Endpoint `GET /system/gpu` retorna GPU disponible y encoders soportados
- [x] Al iniciar la app, detectar GPU y guardar en store

### 8.2 Sistema de Cola
- [x] Crear `src/backend/jobs/queue.py` con cola en memoria (asyncio.Queue)
- [x] `ExportJob` model: `{ id, status, progress, segments, output_path, created, started, finished, error }`
- [x] Estados: `pending`, `running`, `completed`, `failed`, `cancelled`
- [x] Worker único (un job a la vez) o paralelo configurable
- [x] Persistencia de jobs en SQLite para historial

### 8.3 UI de Cola de Trabajos
- [x] Crear componente `JobQueue.tsx` (panel lateral o modal)
- [x] Lista de jobs con: nombre, estado, barra de progreso, velocidad, ETA
- [x] Botón cancelar por job
- [x] Botón limpiar completados
- [x] Notificación cuando un job termina (Electron notification)
- [x] Click en job completado → abrir carpeta de destino

### 8.4 Progreso en tiempo real
- [x] Backend usa Server-Sent Events (SSE) o WebSocket para push de progreso
- [x] Parser de output de FFmpeg: extraer `time=`, `speed=`, `fps=`, `bitrate=`
- [x] Calcular ETA basado en progreso y velocidad
- [x] Frontend actualiza la UI en tiempo real sin polling agresivo

### Notas de Decisiones Técnicas — Fase 8
> _(Actualizar aquí si algo cambia al implementar)_

---

## Fase 9 — Monitoreo & Performance

**Estado:** ✅ Completado  
**Dependencia:** Fase 3 completada  
**Objetivo:** Display de uso de sistema. App fluida con archivos enormes.

### 9.1 Monitor de Sistema
- [x] Crear `src/backend/api/system.py` con endpoint SSE `GET /system/stats`
- [x] Usar `psutil` para: CPU%, RAM usada/total, temperatura (si disponible)
- [x] Usar `pynvml` (si hay NVIDIA) para: GPU%, VRAM usada/total
- [x] Crear componente `SystemMonitor.tsx` en el header
- [x] Display compacto: CPU, GPU, RAM en tiempo real
- [x] Actualizar cada 2 segundos

### 9.2 Performance del Player
- [x] Verificar que el seeking no bloquea el hilo principal
- [x] Lazy loading de thumbnails (IntersectionObserver)
- [x] Virtualización de la tabla de segmentos (si hay muchos)
- [x] Cancelar requests pendientes al hacer nuevos seeks (AbortController)

### 9.3 Performance de la Timeline
- [x] Renderizar canvas solo cuando hay cambios (requestAnimationFrame)
- [x] Usar OffscreenCanvas para renderizado en worker si es necesario
- [x] Throttle del scroll/zoom events
- [x] Solo generar thumbnails para el viewport visible

### 9.4 Archivos enormes
- [x] Verificar que proxy se genera correctamente para archivos 10GB+
- [x] Verificar que el seeking funciona en videos de varias horas
- [x] Verificar que la generación de waveform no consume RAM excesiva
- [x] Streaming de waveform data por chunks si el video es muy largo

### Notas de Decisiones Técnicas — Fase 9
> _(Actualizar aquí si algo cambia al implementar)_

---

## Fase 10 — Funciones Avanzadas & Polish Final

**Estado:** ✅ Completado  
**Dependencia:** Fases 1-9 completadas  
**Objetivo:** Features avanzados, UI polish nivel premium, calidad comercial.

### 10.1 UI Polish
- [x] Animaciones con Framer Motion en: apertura de modal, transiciones de página, hover states
- [x] Skeleton loaders mientras cargan proxies y waveform
- [x] Tooltips en todos los botones con shortcut indicado
- [x] Scroll suave en la timeline
- [x] Drag & Drop visual elegante (overlay con dashed border)
- [x] Verificar que todos los textos, colores e iconos son coherentes

### 10.2 Detección de Silencios
- [x] Endpoint `POST /analysis/silence` usando FFmpeg `silencedetect` filter
- [x] Parámetros: umbral de dB y duración mínima de silencio
- [x] Retornar lista de intervalos silenciosos
- [x] Opción "Crear segmentos excluyendo silencios" automáticamente

### 10.3 Detección de Escenas
- [x] Endpoint `POST /analysis/scenes` usando FFmpeg `scdet` filter
- [x] Retornar timestamps de cambios de escena
- [x] Mostrar en la timeline como marcadores
- [x] Opción "Crear segmento por escena"

### 10.4 Batch Processing
- [x] Permitir abrir múltiples archivos
- [x] Aplicar el mismo set de segmentos a múltiples archivos
- [x] Añadir todos a la cola de exportación

### 10.5 Arquitectura preparada para futuro
- [x] Estructura de plugin/módulo para detección de opening/ending
- [x] Placeholder UI para OCR de subtítulos
- [x] Placeholder UI para generación de capítulos
- [x] Placeholder UI para comparación visual antes/después

### 10.6 Overlay de ayuda
- [x] Presionar `?` → mostrar modal con todos los atajos de teclado
- [x] Sección About con versión de la app y versiones de FFmpeg

### 10.7 Accesibilidad básica
- [x] Navegación por teclado en todos los controles
- [x] ARIA labels en elementos interactivos
- [x] Focus visible en todos los elementos

### 10.8 Empaquetado
- [x] Configurar `electron-builder` para Windows (`.exe`, `.msi`)
- [x] Bundlear FFmpeg y FFprobe binarios para Windows
- [x] Bundlear Python runtime o usar PyInstaller para el backend
- [x] Ícono de la aplicación
- [x] Firma de código (si aplica)

### Notas de Decisiones Técnicas — Fase 10
> _(Actualizar aquí si algo cambia al implementar)_

---

## Registro de Cambios

| Fecha | Fase | Cambio |
|-------|------|--------|
| 2026-06-13 | — | Documento creado. Todas las fases pendientes. |
| 2026-06-13 | 0 | Fase 0 completada. App Electron+React+FastAPI arranca. Descubierto bug ELECTRON_RUN_AS_NODE. |
| 2026-06-13 | 1 | Fase 1 completada. IPC bridge, hooks TanStack Query, 5 routers FastAPI, FFmpeg wrappers. |
| 2026-06-13 | 2 | Fase 2 completada. Proxy async SSE, VideoInfoPanel, RecentFiles, useProxyProgress, videoStore refactored. |
| 2026-06-13 | 3 | Fase 3 completada. Video.js player, playerStore, TransportControls, useKeyboardShortcuts. |
| 2026-06-13 | 4 | Fase 4 completada. Timeline Canvas, waveform SSE PNG, thumbnails lazy, zoom/scroll, auto-scroll, playhead. |
| 2026-06-13 | 5 | Fase 5 completada. segmentStore, SegmentTable, I/O shortcuts, Timeline overlays+handles, TransportControls I/O row. |

| 2026-06-13 | 7 | Fase 7 completada. filter_builder, profiles, ExportDialog, preview endpoint, tests. |

---

## Decisiones de Diseño Globales

> Registrar aquí decisiones que afectan a múltiples fases.

| Decisión | Alternativas consideradas | Razón |
|----------|--------------------------|-------|
| filter_complex para exportación | `-c copy` | Precisión de frame. `-c copy` provoca desincronización |
| Proxy para edición | Editar el original | Performance con archivos enormes |
| Canvas API para timeline | SVG, DOM | Performance con videos de horas |
| FastAPI backend separado | Electron puro con child_process | Separación de concerns, Python tiene mejor ecosistema FFmpeg |

---

*Última actualización: 2026-06-13 — Todas las fases completadas.*
