# PrecisionCut Studio — Plan de Implementación (v3)

> **INSTRUCCIONES PARA LA IA**
>
> Este documento es la versión 3 del plan de implementación del proyecto PrecisionCut Studio, incorporando el Módulo de Unión de Videos (Merge).
> - Lee este archivo para entender el contexto y el avance actual.
> - Al completar sub-tareas, marca los checkboxes (`[x]`).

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
| 11 | Módulo de Merge (Unión) | ✅ Completado |

**Leyenda:** ⬜ Pendiente · 🔄 En Progreso · ✅ Completado · ⚠️ Bloqueado

---

## Contexto del Proyecto

**Nombre:** PrecisionCut Studio  
**Objetivo:** Aplicación de escritorio profesional para corte y exportación de video con precisión absoluta de frame. Alternativa superior a LosslessCut.  
**Directorio raíz:** `c:\Users\Pc\Desktop\PrecisionCut`

### Stack tecnológico
| Capa | Tecnología |
|------|-----------|
| Desktop | Electron |
| Frontend | React 19, TypeScript, TailwindCSS, shadcn/ui, Framer Motion |
| Estado | Zustand, TanStack Query |
| Backend | Python, FastAPI |
| Media | FFmpeg, FFprobe |
| Comunicación | Electron IPC + HTTP |

---

## Estructura de Directorios Target

```
PrecisionCut/
├── src/
│   ├── frontend/
│   │   ├── components/
│   │   │   ├── ToastContainer.tsx       # [NUEVO] Contenedor de Toasts flotantes
│   │   │   ├── CreateFolderDialog.tsx   # [NUEVO] Confirmación de creación de carpeta
│   │   │   └── ...
│   │   ├── pages/
│   │   │   ├── MergePage.tsx            # [NUEVO] UI para fusión de videos
│   │   │   └── ...
│   │   ├── stores/
│   │   │   ├── mergeStore.ts            # [NUEVO] Zustand para listado de merge
│   │   │   ├── toastStore.ts            # [NUEVO] Zustand para notificaciones
│   │   │   └── ...
│   │   ├── hooks/
│   │   │   ├── useProjectAutoSave.ts    # [NUEVO] Autoguardado con debounce
│   │   │   └── ...
│   │   └── ...
│   ├── backend/
│   │   ├── api/
│   │   │   ├── merge.py                 # [NUEVO] Endpoints de validación y nombres
│   │   │   └── ...
│   │   ├── export/
│   │   │   ├── merge.py                 # [NUEVO] Servicio FFmpeg merge demuxer
│   │   │   └── ...
│   │   └── ...
│   └── electron/
│       ├── ipc/
│       │   ├── channels.ts              # Canales actualizados para directorio y autoguardado
│       │   └── handlers.ts              # Handlers actualizados
│       └── preload/
│           └── index.ts                 # ContextBridge actualizado
├── plan_v3.md
└── ...
```

---

## Fase 11 — Módulo de Merge (Unión de Videos)

**Estado:** ✅ Completado  
**Dependencia:** Fases 0-10 completadas  
**Objetivo:** Unir múltiples videos en un único archivo final usando el FFmpeg concat demuxer con codificación de video (GPU con fallback a CPU), generación automática del nombre y monitoreo de progreso.

### 11.1 Frontend: Componentes & Interfaz de Fusión
- [x] Crear la página `src/frontend/pages/MergePage.tsx` con un listado elegante de videos seleccionados.
- [x] Mostrar información por video: nombre, duración, tamaño e icono de estado.
- [x] Botones "Move Up" y "Move Down" en cada fila para reordenar los videos visualmente.
- [x] Agregar selector de carpeta de salida y un campo editable para el nombre del archivo final.
- [x] Botón "Merge" para iniciar la tarea, mostrando progreso en tiempo real (porcentaje, velocidad, ETA).
- [x] Vista final que muestra la ruta del archivo unidor y un botón para "Open Folder".

### 11.2 Frontend: Control de Estado (`mergeStore.ts`)
- [x] Crear el almacén Zustand `src/frontend/stores/mergeStore.ts`.
- [x] Soportar acciones de: `addFiles`, `removeFile`, `moveUp`, `moveDown`, `setOutputFolder` y `setOutputName`.
- [x] Almacenar la lista ordenada de archivos y la ruta absoluta de salida.
- [x] Integrar con `JobQueue` compartida de la aplicación.

### 11.3 Backend: Rutas de la API de Merge
- [x] Crear `src/backend/api/merge.py` y registrarlo en `main.py`.
- [x] Endpoint `POST /merge/validate`:
  - Validar mínimo de 2 archivos.
  - Verificar existencia física de todos los videos.
  - Verificar que el directorio de salida existe y tiene permisos de escritura.
  - Validar espacio suficiente en disco (`shutil.disk_usage`) comparando espacio libre con la suma de tamaños de los videos multiplicada por un factor de seguridad de 1.2.
- [x] Endpoint `POST /merge/generate-name`:
  - Aplicar regex `^(.*?)\s*-\s*\d{1,4}` para videos numerados (ej: `Title - 01.mp4` -> `Title - FULL`).
  - Implementar fallback buscando prefijo común entre todos los nombres de archivo (ej: `vacation_1.mp4`, `vacation_2.mp4` -> `vacation - FULL`).

### 11.4 Backend: Motor de Fusión (`export/merge.py`)
- [x] Crear archivo temporal `concat_<job_id>.txt` con formato `file 'ruta/al/video.mp4'`.
- [x] Formatear las rutas a estilo Unix (barras hacia adelante `/`) para máxima compatibilidad con FFmpeg en Windows.
- [x] Implementar el comando primario usando GPU NVIDIA (`hevc_nvenc`):
  `ffmpeg -y -f concat -safe 0 -i concat.txt -c:v hevc_nvenc -preset p7 -cq 18 -c:a aac -b:a 320k -progress pipe:2 <output_path>`
- [x] Implementar fallback automático a CPU (`libx265`) si el comando de GPU falla:
  `ffmpeg -y -f concat -safe 0 -i concat.txt -c:v libx265 -crf 18 -preset slow -c:a aac -b:a 320k -progress pipe:2 <output_path>`
- [x] Parsear la salida stderr de FFmpeg para actualizar el progreso del job (porcentaje, velocidad, ETA).
- [x] Garantizar la eliminación del archivo `concat_<job_id>.txt` en un bloque `finally`, cubriendo éxito, cancelación o error inesperado.

### 11.5 Electron IPC & Preload
- [x] Agregar `DIALOG_OPEN_FILES` para permitir selección múltiple en el explorador de archivos.
- [x] Registrar manejador en `src/electron/ipc/handlers.ts` utilizando `dialog.showOpenDialog` con la opción `multiSelections`.
- [x] Exponer la interfaz en el preload script y actualizar tipos TS globales.

### 11.6 Navegación UI (completado junto con 11.1)
- [x] Agregar botón "Merge Videos" (icono `Film`) en `AppHeader` para acceder desde el editor.
- [x] Agregar botón "Merge Videos" en `WelcomePage` para acceder sin video cargado.
- [x] Agregar `activePage: 'editor' | 'merge'` en `App.tsx` para enrutar entre editor y merge.
- [x] Conectar `MainLayout` → `AppHeader` con la prop `onMerge`.

---

## Registro de Cambios

| Fecha | Fase | Cambio |
|-------|------|--------|
| 2026-06-13 | 0-10 | Fases base completadas. Reproductor con frames precisos, timeline con canvas, waveforms en cache y exportación listos. |
| 2026-06-14 | 11 | Diseñado el plan v3 para el módulo de Merge de videos con fallback automático de GPU a CPU. |

---

## Decisiones de Diseño Globales

| Decisión | Alternativas consideradas | Razón |
|----------|--------------------------|-------|
| FFmpeg Concat Demuxer con re-codificación | `-c copy` simple | Previene desincronizaciones de audio y video cuando los archivos de origen difieren sutilmente en metadatos, tasas de bits o parámetros de transmisión. |
| Fallback automático GPU -> CPU | Preguntar al usuario o lanzar error si falla | Evita fricción en la experiencia de usuario. La aplicación intenta obtener el máximo rendimiento (NVIDIA) y si no está disponible, cae de manera silenciosa y segura a CPU. |
| Concat a nivel de cola de trabajos | Cola separada para merge | Reutilizar la cola existente `JobQueue` facilita el monitoreo, cancelaciones, barras de progreso y notificaciones globales con cero código duplicado. |
