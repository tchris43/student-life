"""
rag/api_server.py — Local API server bridging the Chrome extension to the RAG pipeline.

Endpoints:
  POST /api/run       — Kick off the full pipeline (scrape → estimate → schedule) in background
  GET  /api/schedule  — Return the latest blueprint.json
  GET  /api/status    — Health check + pipeline progress
"""

import asyncio
import json
import threading
from pathlib import Path

from flask import Flask, jsonify
from flask_cors import CORS

import pipeline  # our coordinator

DIR = Path(__file__).resolve().parent
BLUEPRINT_FILE = DIR / "blueprint.json"

app = Flask(__name__)
CORS(app)


# ── Endpoints ────────────────────────────────────────────────────────────────

@app.route("/api/status", methods=["GET"])
def status():
    """Health check + live pipeline progress."""
    return jsonify({
        "status": "ok",
        "blueprintExists": BLUEPRINT_FILE.exists(),
        **pipeline.status,
    })


@app.route("/api/schedule", methods=["GET"])
def get_schedule():
    """Return the latest blueprint for the popup to render."""
    if not BLUEPRINT_FILE.exists():
        return jsonify({
            "error": "No schedule yet. Click Sync Now in the popup to generate one."
        }), 404

    with open(BLUEPRINT_FILE, "r", encoding="utf-8") as f:
        blueprint = json.load(f)

    return jsonify(blueprint)


@app.route("/api/run", methods=["POST"])
def run_pipeline():
    """
    Kick off the full pipeline in a background thread.
    Returns 202 immediately so the popup can poll /api/status.
    """
    if pipeline.status["running"]:
        return jsonify({"message": "Pipeline already running", "running": True}), 202

    def _run():
        asyncio.run(pipeline.run_pipeline())

    thread = threading.Thread(target=_run, daemon=True)
    thread.start()

    return jsonify({"message": "Pipeline started", "running": True}), 202


# ── Entry point ───────────────────────────────────────────────────────────────

if __name__ == "__main__":
    print("🚀 UpShift API Server — http://localhost:5050")
    print(f"   Blueprint: {BLUEPRINT_FILE}")
    print(f"   Endpoints: GET /api/status | GET /api/schedule | POST /api/run")
    app.run(host="127.0.0.1", port=5050, debug=False)
