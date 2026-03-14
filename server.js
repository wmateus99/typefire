const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HOST = '0.0.0.0';
const PORT = 8000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DB_PATH = path.join(ROOT, 'typefire.db');

function sqlEscape(value) {
  return String(value).replace(/'/g, "''");
}

function runSql(sql, { json = false } = {}) {
  const args = [DB_PATH];
  if (json) args.push('-json');
  args.push(sql);
  return execFileSync('sqlite3', args, { encoding: 'utf8' });
}

function readSqlRows(sql) {
  const out = runSql(sql, { json: true }).trim();
  if (!out) return [];
  return JSON.parse(out);
}

function initDb() {
  runSql(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS scores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id INTEGER NOT NULL,
      points INTEGER NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(player_id) REFERENCES players(id)
    );

    CREATE TABLE IF NOT EXISTS prompts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      text TEXT NOT NULL UNIQUE,
      difficulty TEXT NOT NULL CHECK(difficulty IN ('Fácil', 'Médio', 'Difícil'))
    );
  `);

  const rows = readSqlRows('SELECT COUNT(*) AS total FROM prompts;');
  const count = Number(rows?.[0]?.total || 0);
  if (count === 0) {
    runSql(`
      INSERT INTO prompts(text, difficulty) VALUES
      ('gato', 'Fácil'),
      ('janela', 'Fácil'),
      ('teclado', 'Fácil'),
      ('cor neutra', 'Fácil'),
      ('computador', 'Médio'),
      ('praticar digitacao', 'Médio'),
      ('ritmo constante', 'Médio'),
      ('desafio progressivo', 'Médio'),
      ('persistencia e foco constroem velocidade', 'Difícil'),
      ('o tempo exige precisao em cada palavra', 'Difícil'),
      ('classificacao geral atualizada em tempo real', 'Difícil'),
      ('concentracao transforma erros em aprendizado', 'Difícil');
    `);
  }
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
  });
  res.end(body);
}

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

function serveStatic(req, res) {
  const rawPath = req.url.split('?')[0];
  const safePath = rawPath === '/' ? '/index.html' : rawPath;
  const normalized = path.normalize(safePath).replace(/^([.][.][/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'Acesso negado' });
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'Arquivo não encontrado' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType(filePath),
      'Cache-Control': 'no-store',
      'Content-Length': data.length,
    });
    res.end(data);
  });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

async function handler(req, res) {
  const urlPath = req.url.split('?')[0];

  if (req.method === 'GET' && urlPath === '/api/prompts') {
    const rows = readSqlRows('SELECT id, text, difficulty FROM prompts ORDER BY difficulty, id;');
    const grouped = { Fácil: [], Médio: [], Difícil: [] };
    rows.forEach((r) => grouped[r.difficulty].push({ id: r.id, text: r.text }));
    return sendJson(res, 200, grouped);
  }

  if (req.method === 'GET' && urlPath === '/api/rankings') {
    const top3 = readSqlRows(`
      SELECT p.full_name, p.code, s.points, s.created_at
      FROM scores s
      JOIN players p ON p.id = s.player_id
      ORDER BY s.points DESC, s.created_at ASC
      LIMIT 3;
    `);

    const general = readSqlRows(`
      SELECT
        p.full_name,
        p.code,
        MAX(s.points) AS best_points,
        COUNT(s.id) AS rounds_played
      FROM players p
      JOIN scores s ON s.player_id = p.id
      GROUP BY p.id
      ORDER BY best_points DESC, rounds_played DESC, p.full_name ASC;
    `);

    return sendJson(res, 200, { top3, general });
  }

  if (req.method === 'POST' && urlPath === '/api/scores') {
    let body;
    try {
      body = await parseBody(req);
    } catch {
      return sendJson(res, 400, { error: 'JSON inválido' });
    }

    const fullName = String(body.fullName || '').trim();
    const code = String(body.code || '').trim();
    const points = Number.parseInt(body.points, 10);

    if (!fullName || !code) {
      return sendJson(res, 400, { error: 'Nome completo e código são obrigatórios' });
    }
    if (!Number.isInteger(points) || points < 0) {
      return sendJson(res, 400, { error: 'Pontuação inválida' });
    }

    const nameEsc = sqlEscape(fullName);
    const codeEsc = sqlEscape(code);

    runSql(`
      INSERT INTO players(code, full_name)
      VALUES ('${codeEsc}', '${nameEsc}')
      ON CONFLICT(code)
      DO UPDATE SET
        full_name = excluded.full_name,
        updated_at = CURRENT_TIMESTAMP;

      INSERT INTO scores(player_id, points)
      SELECT id, ${points}
      FROM players
      WHERE code = '${codeEsc}';
    `);

    return sendJson(res, 201, { message: 'Pontuação salva com sucesso' });
  }

  if (urlPath.startsWith('/api/')) {
    return sendJson(res, 404, { error: 'Endpoint não encontrado' });
  }

  serveStatic(req, res);
}

initDb();

http.createServer((req, res) => {
  handler(req, res).catch((err) => {
    console.error(err);
    sendJson(res, 500, { error: 'Erro interno do servidor' });
  });
}).listen(PORT, HOST, () => {
  console.log(`Typefire rodando em http://${HOST}:${PORT}`);
});
