import json
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
DB_PATH = BASE_DIR / "typefire.db"


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_conn()
    cur = conn.cursor()
    cur.executescript(
        """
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
        """
    )

    prompt_count = cur.execute("SELECT COUNT(*) AS total FROM prompts").fetchone()["total"]
    if prompt_count == 0:
        prompts = [
            ("gato", "Fácil"),
            ("janela", "Fácil"),
            ("teclado", "Fácil"),
            ("cor neutra", "Fácil"),
            ("computador", "Médio"),
            ("praticar digitacao", "Médio"),
            ("ritmo constante", "Médio"),
            ("desafio progressivo", "Médio"),
            ("persistencia e foco constroem velocidade", "Difícil"),
            ("o tempo exige precisao em cada palavra", "Difícil"),
            ("classificacao geral atualizada em tempo real", "Difícil"),
            ("concentracao transforma erros em aprendizado", "Difícil"),
        ]
        cur.executemany("INSERT INTO prompts(text, difficulty) VALUES (?, ?)", prompts)

    conn.commit()
    conn.close()


class TypefireHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def _send_json(self, status, payload):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length == 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw)

    def do_GET(self):
        parsed = urlparse(self.path)

        if parsed.path == "/api/prompts":
            conn = get_conn()
            rows = conn.execute(
                "SELECT id, text, difficulty FROM prompts ORDER BY difficulty, id"
            ).fetchall()
            conn.close()
            by_diff = {"Fácil": [], "Médio": [], "Difícil": []}
            for row in rows:
                by_diff[row["difficulty"]].append({"id": row["id"], "text": row["text"]})
            return self._send_json(200, by_diff)

        if parsed.path == "/api/rankings":
            conn = get_conn()
            top3 = conn.execute(
                """
                SELECT p.full_name, p.code, s.points, s.created_at
                FROM scores s
                JOIN players p ON p.id = s.player_id
                ORDER BY s.points DESC, s.created_at ASC
                LIMIT 3
                """
            ).fetchall()

            general = conn.execute(
                """
                SELECT
                    p.full_name,
                    p.code,
                    MAX(s.points) AS best_points,
                    COUNT(s.id) AS rounds_played
                FROM players p
                JOIN scores s ON s.player_id = p.id
                GROUP BY p.id
                ORDER BY best_points DESC, rounds_played DESC, p.full_name ASC
                """
            ).fetchall()
            conn.close()
            return self._send_json(
                200,
                {
                    "top3": [dict(row) for row in top3],
                    "general": [dict(row) for row in general],
                },
            )

        return super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/scores":
            return self._send_json(404, {"error": "Endpoint não encontrado"})

        try:
            body = self._read_json()
        except json.JSONDecodeError:
            return self._send_json(400, {"error": "JSON inválido"})

        full_name = str(body.get("fullName", "")).strip()
        code = str(body.get("code", "")).strip()

        try:
            points = int(body.get("points", 0))
        except (TypeError, ValueError):
            points = -1

        if not full_name or not code:
            return self._send_json(400, {"error": "Nome completo e código são obrigatórios"})
        if points < 0:
            return self._send_json(400, {"error": "Pontuação inválida"})

        conn = get_conn()
        cur = conn.cursor()

        player = cur.execute("SELECT id FROM players WHERE code = ?", (code,)).fetchone()
        if player:
            player_id = player["id"]
            cur.execute(
                "UPDATE players SET full_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (full_name, player_id),
            )
        else:
            cur.execute(
                "INSERT INTO players(code, full_name) VALUES (?, ?)",
                (code, full_name),
            )
            player_id = cur.lastrowid

        cur.execute(
            "INSERT INTO scores(player_id, points) VALUES (?, ?)",
            (player_id, points),
        )
        conn.commit()
        conn.close()

        return self._send_json(201, {"message": "Pontuação salva com sucesso"})


def run():
    init_db()
    server = ThreadingHTTPServer(("0.0.0.0", 8000), TypefireHandler)
    print("Typefire rodando em http://0.0.0.0:8000")
    server.serve_forever()


if __name__ == "__main__":
    run()
