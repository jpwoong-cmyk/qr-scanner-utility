# MouseLens by jDeaMouse

Serve this folder at the root of an HTTPS site or run python -m http.server 8000 here and visit http://localhost:8000. Opening index.html from disk will block browser modules. On Vercel use Other, no build step, with this folder as the project root.

Scan with the camera or a local image. Create QR accepts web links. Links are never opened automatically. Link checks inspect the address locally, without following redirects or confirming site safety. The previous optional online investigation UI is hidden. Existing backend source and environment variable names are retained for compatibility. Hiding the UI does not disable an existing configured backend.

The logo is j.brand.png from NewsAI. The footer uses its creator signature. mouselens.css contains the theme. The QR scanner and generator dependencies are in utility/. The generator is Kazuhiko Arase's qrcode-generator 1.4.4 (MIT).
