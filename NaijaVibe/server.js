
const path = require('path');
const fs = require('fs');
const express = require('express');
const morgan = require('morgan');
const Database = require('better-sqlite3');
const slugify = require('slugify');
const axios = require('axios');

const app = express();
const OMDb_API_KEY = '27fa148a';
const PORT = process.env.PORT || 3000;

// Paths
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'app.db');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Middleware
app.use(morgan('dev'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(PUBLIC_DIR));

// View engine
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

// Ensure data dir
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// DB init
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS genres (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS movies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  release_year INTEGER,
  download_path TEXT NOT NULL,
  cover_path TEXT DEFAULT '/images/default-cover.png',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  downloads INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS movie_genres (
  movie_id INTEGER,
  genre_id INTEGER,
  PRIMARY KEY (movie_id, genre_id),
  FOREIGN KEY (movie_id) REFERENCES movies(id),
  FOREIGN KEY (genre_id) REFERENCES genres(id)
);
`);

// Helper functions
function ensureSlug(text) {
  return slugify(text, { lower: true, strict: true });
}

function getOrCreateGenre(name) {
  const slug = ensureSlug(name);
  const row = db.prepare('SELECT * FROM genres WHERE slug = ?').get(slug);
  if (row) return row.id;
  const info = db.prepare('INSERT INTO genres (name, slug) VALUES (?,?)').run(name, slug);
  return info.lastInsertRowid;
}

// Seed if empty
const movieCount = db.prepare('SELECT COUNT(*) as c FROM movies').get().c;
if (movieCount === 0) {
  try {
    const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'seed.json'), 'utf-8'));
    const addMovie = db.prepare(`INSERT INTO movies (title, slug, description, release_year, download_path, cover_path) VALUES (?,?,?,?,?,?)`);
    const addMG = db.prepare(`INSERT INTO movie_genres (movie_id, genre_id) VALUES (?,?)`);

    for (const m of seed.movies) {
      const slug = ensureSlug(m.title);
      const info = addMovie.run(m.title, slug, m.description || '', m.release_year, m.download_path, m.cover_path || '/images/default-cover.png');
      const movieId = info.lastInsertRowid;
      for (const g of (m.genres || [])) {
        const gid = getOrCreateGenre(g);
        addMG.run(movieId, gid);
      }
    }
    console.log('Database seeded.');
  } catch (e) {
    console.warn('No seed run (missing seed file or parse error):', e.message);
  }
}

// Queries
const q = {
  latest: db.prepare(`SELECT * FROM movies ORDER BY datetime(created_at) DESC LIMIT ?`),
  trending: db.prepare(`SELECT * FROM movies ORDER BY downloads DESC LIMIT ?`),
  bySlug: db.prepare(`SELECT * FROM movies WHERE slug = ?`),
  genresForMovie: db.prepare(`SELECT g.* FROM genres g JOIN movie_genres mg ON mg.genre_id = g.id WHERE mg.movie_id = ?`),
  search: db.prepare(`
    SELECT * FROM movies
    WHERE title LIKE ?
    ORDER BY datetime(created_at) DESC
    LIMIT 100
  `),
  listByGenre: db.prepare(`
    SELECT * FROM movies
    WHERE id IN (SELECT movie_id FROM movie_genres mg JOIN genres g ON g.id = mg.genre_id WHERE g.slug = ?)
    ORDER BY datetime(created_at) DESC
  `),
  genreBySlug: db.prepare(`SELECT * FROM genres WHERE slug = ?`),
  allGenres: db.prepare(`SELECT * FROM genres ORDER BY name ASC`)
};

// Routes
app.get('/', (req, res) => {
  const latest = q.latest.all(12);
  const trending = q.trending.all(8);
  res.render('index', { latest, trending, title: 'MovieVibe — Latest & Trending', description: 'Stream and download the latest movies.' });
});

app.get('/movie/:slug', (req, res) => {
  const item = q.bySlug.get(req.params.slug);
  if (!item) return res.status(404).render('404', { title: 'Not Found' });
  const genres = q.genresForMovie.all(item.id);
  res.render('movie', { item, genres, title: `${item.title} | MovieVibe`, description: item.description || item.title });
});

app.get('/download/:slug', (req, res) => {
  const item = q.bySlug.get(req.params.slug);
  if (!item) return res.status(404).render('404', { title: 'Not Found' });
  // Increment download count
  db.prepare('UPDATE movies SET downloads = downloads + 1 WHERE id = ?').run(item.id);
  const file = path.join(PUBLIC_DIR, item.download_path.replace(/^\/+/, ''));
  if (!fs.existsSync(file)) return res.status(404).send('File not found');
  res.setHeader('Content-Disposition', `attachment; filename="${slugify(item.title)}.mp4"`);
  res.sendFile(file);
});

app.get('/search', (req, res) => {
  const qstr = (req.query.q || '').trim();
  if (!qstr) return res.render('list', { items: [], title: 'Search', heading: 'Search', q: '', description: 'Search for movies.' });
  const items = q.search.all(`%${qstr}%`);
  res.render('list', { items, title: `Search: ${qstr}`, heading: `Results for "${qstr}"`, q: qstr, description: `Search results for ${qstr}` });
});

app.get('/genre/:slug', (req, res) => {
  const g = q.genreBySlug.get(req.params.slug);
  if (!g) return res.status(404).render('404', { title: 'Genre not found' });
  const items = q.listByGenre.all(req.params.slug);
  res.render('list', { items, title: `${g.name} — Genre`, heading: g.name, q: '', description: `Watch and download ${g.name} movies.` });
});

// Minimal dev-only admin to add movies
app.get('/admin/new', (req, res) => {
  res.render('admin_new', { title: 'Add Movie — Admin', description: 'Add new movie' });
});
app.post('/admin/new', (req, res) => {
  const { title, description, release_year, download_path, cover_path, genres } = req.body;
  if (!title || !download_path) return res.status(400).send('Missing fields');
  const slug = ensureSlug(title);
  const info = db.prepare(`INSERT INTO movies (title, slug, description, release_year, download_path, cover_path) VALUES (?,?,?,?,?,?)`)
    .run(title, slug, description || '', release_year, download_path, cover_path || '/images/default-cover.png');
  const movieId = info.lastInsertRowid;
  const list = (genres || '').split(',').map(s => s.trim()).filter(Boolean);
  const addMG = db.prepare(`INSERT INTO movie_genres (movie_id, genre_id) VALUES (?,?)`);
  for (const g of list) {
    const gid = getOrCreateGenre(g);
    addMG.run(movieId, gid);
  }
  res.redirect('/movie/' + slug);
});

app.get('/admin/fetch', (req, res) => {
  res.render('admin_fetch', { title: 'Fetch Movie — Admin', description: 'Fetch movie from OMDb' });
});

async function fetchAndSaveMovie(title) {
  try {
    const response = await axios.get(`http://www.omdbapi.com/?t=${title}&apikey=${OMDb_API_KEY}`);
    const movieData = response.data;
    if (movieData.Response === 'False') {
      return { success: false, message: movieData.Error };
    }

    const slug = ensureSlug(movieData.Title);
    const existingMovie = q.bySlug.get(slug);
    if (existingMovie) {
      return { success: false, message: 'Movie already exists in the database.' };
    }

    const info = db.prepare(`INSERT INTO movies (title, slug, description, release_year, download_path, cover_path) VALUES (?,?,?,?,?,?)`)
      .run(movieData.Title, slug, movieData.Plot, movieData.Year, '', movieData.Poster);
    const movieId = info.lastInsertRowid;
    const genres = movieData.Genre.split(',').map(s => s.trim()).filter(Boolean);
    const addMG = db.prepare(`INSERT INTO movie_genres (movie_id, genre_id) VALUES (?,?)`);
    for (const g of genres) {
      const gid = getOrCreateGenre(g);
      addMG.run(movieId, gid);
    }
    return { success: true, slug: slug };
  } catch (error) {
    console.error('Error fetching and saving movie:', error);
    return { success: false, message: 'Error fetching and saving movie.' };
  }
}

app.post('/api/fetch', async (req, res) => {
  const { title } = req.body;
  if (!title) return res.status(400).json({ success: false, message: 'Missing title' });
  const result = await fetchAndSaveMovie(title);
  if (result.success) {
    res.json({ success: true, slug: result.slug });
  } else {
    res.status(400).json({ success: false, message: result.message });
  }
});

// API (basic)
app.get('/api/movies', (req, res) => {
  const latest = q.latest.all(50);
  res.json(latest);
});

// 404
app.use((req, res) => {
  res.status(404).render('404', { title: 'Not Found' });
});

app.listen(PORT, () => {
  console.log(`MovieVibe running on http://localhost:${PORT}`);
});

module.exports = app;
