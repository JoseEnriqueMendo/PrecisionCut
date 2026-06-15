# plan_v2.md — Persistencia de Proyectos (Estilo LosslessCut)

Este plan describe la arquitectura y pasos para implementar el sistema de persistencia automática de proyectos.

## OBJETIVO
Cuando un usuario vuelva a abrir el mismo video, todos sus segmentos, cortes y configuraciones asociadas deben restaurarse automáticamente sin modificar el archivo de video original.

---

## 1. CONFIGURACIÓN DE CARPETA DE PROYECTOS

### "Project Storage Folder"
- Se almacenará en el `settingsStore` del frontend (guardado en `localStorage`).
- Si no está configurado, el sistema usará por defecto `<AppUserData>/projects`.
- Se añadirá una sección de administración en la UI (Settings Dialog) para:
  1. **Abrir carpeta de proyectos:** Abre la ruta en el explorador de archivos del sistema operativo.
  2. **Cambiar carpeta de proyectos:** Permite seleccionar cualquier carpeta del disco mediante un diálogo nativo de Electron.
  3. **Exportar proyecto:** Guarda el estado del proyecto actual como un archivo `.pcs` manual.
  4. **Importar proyecto:** Carga un archivo `.pcs` manual.
  5. **Eliminar proyecto guardado:** Elimina el archivo JSON persistido de la base de datos de auto-guardado para el video actual.
- **Creación automática:** Al iniciar el programa o cambiar de carpeta, si la ruta seleccionada no existe en el disco, se mostrará un modal estilizado ofreciendo crearla de forma automática.

---

## 2. IDENTIFICACIÓN ÚNICA DEL VIDEO

Cada video tendrá un `videoId` hash calculado de manera instantánea y robusta sin necesidad de leer todo el archivo en memoria (lo cual es vital para archivos enormes de 50GB o más):
```typescript
videoId = sha256(absolutePath + fileSize + lastModified)
```
- **Fórmula de entrada:** Ruta completa del video + tamaño en bytes + fecha de última modificación (mtime).
- **Cálculo:** Se ejecutará de forma síncrona en el proceso principal de Electron (NodeJS) a través de un canal IPC al abrir el archivo.

---

## 3. FORMATO DE PROYECTO (`<videoId>.json`)

Cada proyecto persistido se guardará como un archivo JSON individual dentro de la carpeta seleccionada con el nombre del hash.

**Ejemplo de estructura:**
```json
{
  "version": 1,
  "videoPath": "D:/Videos/MyVideo.mp4",
  "lastOpened": "2026-06-14T10:20:00Z",
  "segments": [
    {
      "id": "seg1",
      "start": 12.5,
      "end": 45.8
    },
    {
      "id": "seg2",
      "start": 120.0,
      "end": 180.0
    }
  ],
  "zoomLevel": 3,
  "playheadPosition": 145.2
}
```

---

## 4. GUARDADO AUTOMÁTICO (AUTO-SAVE)

- **Sin botón manual:** El guardado se activa automáticamente en respuesta a eventos del frontend.
- **Acciones que disparan el auto-guardado:**
  - Crear un segmento.
  - Eliminar un segmento.
  - Editar el inicio (I) o el final (O) de un segmento.
  - Arrastrar los handles de un segmento en el timeline.
  - Modificar el zoom.
  - Desplazar o mover el cursor de tiempo (playhead).
- **Throttling/Debounce (800ms):** Para evitar escrituras excesivas y optimizar el rendimiento del disco, se implementará un temporizador con retardo de 800ms. Esto garantiza que la pérdida de progreso ante cierres inesperados sea menor a 1 segundo.

---

## 5. RECUPERACIÓN AUTOMÁTICA (AUTO-RESTORE)

Al abrir un video:
1. Calcular el `videoId`.
2. Verificar si existe el archivo `<videoId>.json` en la carpeta de proyectos.
3. Si existe:
   - Cargar los segmentos.
   - Restaurar el zoom.
   - Posicionar el cursor en la posición guardada (`playheadPosition`).
   - Mostrar una notificación toast flotante y animada: **"Proyecto restaurado automáticamente"**.
4. Si no existe:
   - Iniciar con el timeline y la lista de segmentos vacíos.

---

## 6. COMPONENTES Y ARCHIVOS A MODIFICAR/CREAR

### Proceso Principal (Electron Main & Preload)
- **`src/electron/ipc/channels.ts`:** Registrar canales para diálogos de carpetas y operaciones de archivos de autoguardado.
- **`src/electron/ipc/handlers.ts`:** Registrar manejadores para calcular el hash, crear carpetas, seleccionar directorios y hacer I/O de los archivos JSON.
- **`src/electron/preload/index.ts`:** Exponer las funciones al contextBridge.
- **`src/frontend/types/electron.d.ts`:** Declarar tipos TypeScript globales para el bridge.

### Frontend (Stores & Hooks)
- **`src/frontend/stores/settingsStore.ts`:** Almacenar de forma persistente la ruta de la carpeta del proyecto.
- **`src/frontend/stores/projectStore.ts`:** Guardar el `currentVideoId` actual y bandera de autoguardado.
- **`src/frontend/stores/toastStore.ts` [NUEVO]:** Control de mensajes y alertas globales (toasts).
- **`src/frontend/hooks/useProjectAutoSave.ts` [NUEVO]:** Hook que se suscribe a los cambios del timeline, segmentos y reproductor, ejecutando la persistencia con debounce.

### Frontend (Componentes de UI)
- **`src/frontend/components/ToastContainer.tsx` [NUEVO]:** Elemento flotante premium con animaciones para avisar de la restauración.
- **`src/frontend/components/CreateFolderDialog.tsx` [NUEVO]:** Diálogo modal para confirmar la creación automática de la carpeta si no existe.
- **`src/frontend/components/SettingsDialog.tsx`:** Añadir sección con las 5 opciones de gestión de proyectos.
- **`src/frontend/pages/Welcome.tsx`:** Hookear la carga del video con la verificación de auto-restauración.
- **`src/frontend/App.tsx`:** Montar el `ToastContainer` a nivel de raíz.

---

## 7. PLAN DE VERIFICACIÓN

1. **Prueba de Creación de Carpeta:** Borrar la carpeta de proyectos seleccionada y verificar que al abrir un video el programa ofrece crearla y lo hace con éxito.
2. **Prueba de Auto-Guardado:** Modificar un segmento y playhead, cerrar la app a la fuerza (Task Manager). Abrir de nuevo el video y constatar que todo sigue igual.
3. **Prueba de Performance:** Cargar un video de más de 50GB. Verificar que el cálculo de `videoId` y la apertura sean instantáneos.
4. **Prueba de Opciones de Gestión:** Probar los botones de "Abrir carpeta", "Cambiar carpeta", "Exportar", "Importar" y "Eliminar datos" desde el panel de Settings.
