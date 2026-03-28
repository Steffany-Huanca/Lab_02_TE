import express from 'express';
import Database from 'better-sqlite3';
import 'dotenv/config'; // <-- Importamos las variables de entorno

const app = express();

// Ahora leemos desde el archivo .env
const PORT = process.env.PORT || 3000;
const UA = process.env.USER_AGENT || 'LabUCSM/1.0 (laboratorio academico)';

// Configuración de la Base de Datos SQLite
const db = new Database('historial.db');

// Creamos la tabla 'busquedas' si no existe
db.exec(`
  CREATE TABLE IF NOT EXISTS busquedas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    origen_lat TEXT,
    origen_lon TEXT,
    destino_lat TEXT,
    destino_lon TEXT,
    distancia_km TEXT,
    duracion_min TEXT,
    fecha DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

app.use(express.json());
app.use(express.static('public'));

/* ── Helper: fetch con User-Agent ── */
const osmFetch = url =>
    fetch(url, { headers: { 'User-Agent': UA } }).then(r => r.json());
/* ── Endpoint 1: Geocodificación inversa (Nominatim) ── */
app.get('/api/geocode', async(req, res) => {
    const { lat, lon } = req.query;
    if (!lat || !lon)
        return res.status(400).json({ error: 'Se requieren lat y lon' });
    try {
        const url = `https://nominatim.openstreetmap.org/reverse` +
            `?lat=${lat}&lon=${lon}&format=json`;
        const data = await osmFetch(url);
        let ciudadEncontrada = "";
        let paisEncontrado = "";

        if (data.address) {
            ciudadEncontrada = data.address.city || data.address.town;
            paisEncontrado = data.address.country;
        }

        res.json({
            direccion: data.display_name,
            ciudad: ciudadEncontrada,
            pais: paisEncontrado
        });

    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});
/* ── Endpoint 2: Ruta entre dos puntos (OSRM) + Guardar Historial ── */
app.get('/api/ruta', async(req, res) => {
    const { oLat, oLon, dLat, dLon } = req.query;

    if (!oLat || !oLon || !dLat || !dLon)
        return res.status(400).json({ error: 'Se requieren coordenadas de origen y destino' });

    try {
        const url = `https://router.project-osrm.org/route/v1/driving/${oLon},${oLat};${dLon},${dLat}?overview=false`;
        const data = await osmFetch(url);

        if (data.code !== 'Ok')
            return res.status(502).json({ error: data.code });

        const ruta = data.routes[0];
        const distancia = (ruta.distance / 1000).toFixed(2);
        const duracion = (ruta.duration / 60).toFixed(1);

        // Guardar en la base de datos
        const stmt = db.prepare('INSERT INTO busquedas (origen_lat, origen_lon, destino_lat, destino_lon, distancia_km, duracion_min) VALUES (?, ?, ?, ?, ?, ?)');
        stmt.run(oLat, oLon, dLat, dLon, distancia, duracion);

        // Enviar respuesta al cliente
        res.json({
            distancia_km: distancia,
            duracion_min: duracion,
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});
/* ── Endpoint 4: Geocodificación directa (Dirección a Coordenadas) ── */
app.get('/api/buscar', async(req, res) => {
    const { q } = req.query;

    if (!q) return res.status(400).json({ error: 'Se requiere una dirección' });

    try {
        // Usamos /search en lugar de /reverse
        const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1`;
        const data = await osmFetch(url);

        if (data.length === 0) {
            return res.status(404).json({ error: 'No se encontraron coordenadas para esa dirección' });
        }

        // Nominatim devuelve un arreglo en las búsquedas directas, tomamos el primer resultado
        res.json({
            lat: data[0].lat,
            lon: data[0].lon,
            direccion_completa: data[0].display_name
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});
/* ── Endpoint 3: Obtener el Historial ── */
app.get('/api/historial', (req, res) => {
    try {
        const stmt = db.prepare('SELECT * FROM busquedas ORDER BY fecha DESC LIMIT 10');

        // Obtenemos los datos y convertimos la fecha a hora de Perú
        const historial = stmt.all().map(fila => {
            const fechaUTC = new Date(fila.fecha + 'Z');

            // Lo convertimos a formato local (Perú)
            fila.fecha = fechaUTC.toLocaleString('es-PE', { timeZone: 'America/Lima' });
            return fila;
        });

        res.json(historial);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});
app.listen(PORT, () =>
    console.log(`Servidor en http://localhost:${PORT}`)
)