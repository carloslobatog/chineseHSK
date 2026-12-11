# Hanzi HSK 1–2 · PWA Offline + Ranking de Clase

Aplicación web progresiva (PWA) escrita en **React + TypeScript + Vite** centrada exclusivamente en repasar caracteres **Hanzi de HSK 1 y HSK 2**, con práctica **100 % sin conexión**, inicio de sesión opcional con **Google (Supabase OAuth)** y **ranking competitivo por salas de clase**.

## Características principales

- **Menú de entrada (`HomeMenuView`)**: pantalla inicial con tu resumen de XP/racha para elegir directamente entre los dos modos de juego (**Repaso de Hanzi** o **Completar Frases**) y filtrar por HSK 1, HSK 2 o HSK 1–2.
- **Juego de Completar Frases HSK 1–2 (`SentenceQuizView`)**: 100 oraciones seleccionadas (50 HSK 1 + 50 HSK 2 en `public/data/hsk-sentences.json`, generables con `npm run generate-sentences`) con 4 opciones, atajos de teclado (`1`–`4` y `Enter`), toggles de pinyin/traducción, audio local, explicación gramatical en español, salto directo al lienzo para practicar los Hanzi de la respuesta y `+15 XP` por acierto para el ranking.
- **Pipeline de datos limpio (`scripts/prepare-data.mjs`)**: cruza automáticamente el vocabulario oficial HSK 1–2 (`complete-hsk-vocabulary`), **Make Me a Hanzi** (`dictionary.txt` + `graphics.txt`) y **CC-CEDICT** (MDBG) en dos JSON autocontenidos:
  - `public/data/hsk-hanzi.json` (346 Hanzi: 178 HSK 1 + 168 HSK 2 con lecturas, tonos, formas tradicionales, radical Kangxi en español, descomposición IDS, etimología y palabras de ejemplo).
  - `public/data/hanzi-strokes.json` (trazos SVG, medianas y `radStrokes` para los 346 caracteres).
- **Componente `<HanziCanvas>` con `hanzi-writer`**:
  - Cuadrícula caligráfica *Mi-zi-ge* (米字格).
  - **Modo Animación**: reproducción completa, pausa/reanudación, bucle, selector de velocidad (`0.6×`, `1×`, `1.6×`), resaltado del radical en rojo cinabrio y reproducción trazo a trazo.
  - **Modo Quiz con detección de errores**: seguimiento por trazo, detección de trazos en sentido inverso, pistas manuales y automáticas tras 3 fallos, contorno de calco activable y resumen de precisión.
  - **Panel de radical y descomposición**: radical Kangxi con significado en español, conteo de trazos del radical, descomposición IDS interactiva y etimología.
- **100 % sin red (PWA + `charDataLoader` local)**:
  - `vite-plugin-pwa` con manifiesto, iconos PNG (192×192, 512×512, maskable y Apple Touch Icon) y precaché Workbox de toda la app y sus JSON locales.
  - `charDataLoader` personalizado (`src/services/charDataCache.ts`) respaldado por memoria RAM + **IndexedDB** + bundle local precacheado (0 llamadas a CDNs externos).
- **Login con Google y Ranking de clase (Supabase)**:
  - Inicio de sesión con **Google OAuth** y sincronización offline-first (si practicas sin red, tus puntos se suben automáticamente al reconectar).
  - **Salas de clase** mediante código (ej. `CHINO-2026`) y botón **Invitar clase** que genera un enlace directo `?clase=CHINO-2026` para pasárselo a tus compañeros.
  - **Puntos XP combinados** (repasos + quizzes + bonus por precisión + Hanzi dominados + racha diaria) con podio Top 3 y filtros por **Semanal**, **General (XP)**, **Dominados** y **Racha**, tanto en **Mi clase** como **Global**.
  - Tus mnemotecnias y progreso se respaldan en `user_cloud_state` con políticas **RLS privadas por usuario** y además conservas la exportación/importación local en JSON.

## Configurar Supabase + Google OAuth (gratis en 3 pasos)

1. **Crear proyecto y tablas en Supabase**:
   - Entra en [supabase.com](https://supabase.com) y crea un proyecto gratuito.
   - Abre **SQL Editor**, pega el contenido completo de `supabase/schema.sql` y ejecútalo.
2. **Activar inicio de sesión con Google**:
   - En [Google Cloud Console](https://console.cloud.google.com/apis/credentials), crea un **ID de cliente de OAuth 2.0 (Aplicación web)** y añade como URI de redirección autorizada la callback URL de tu proyecto Supabase (`https://<tu-proyecto>.supabase.co/auth/v1/callback`).
   - En Supabase → **Authentication → Providers → Google**, habilita Google y pega tu `Client ID` y `Client Secret`.
   - En Supabase → **Authentication → URL Configuration**, añade en *Site URL* y *Redirect URLs* tanto `http://localhost:5173` (pruebas) como la URL donde despliegues la PWA (ej. `https://tu-app.vercel.app`).
3. **Configurar variables de entorno**:
   - Copia `.env.example` a `.env.local` (y añade las mismas dos variables en Vercel o Netlify al desplegar):
     ```env
     VITE_SUPABASE_URL=https://tu-proyecto.supabase.co
     VITE_SUPABASE_ANON_KEY=tu-clave-anon-publica
     ```

## Comandos

```bash
# Instalar dependencias
npm install

# (Opcional) Regenerar los JSON locales desde HSK 1–2, Make Me a Hanzi y CC-CEDICT
npm run prepare-data
npm run prepare-data:refresh

# (Opcional) Regenerar los iconos PNG PWA desde public/favicon.svg
npm run generate-icons

# Desarrollo
npm run dev

# Compilación de producción (lista para subir a Vercel / Netlify)
npm run build
npm run preview
```
