"""Local multilingual sentence embeddings for Battir."""
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

tokenizer = Tokenizer.from_file("tokenizer.json")
tokenizer.enable_truncation(max_length=128)
tokenizer.enable_padding()
options = ort.SessionOptions()
options.intra_op_num_threads = 2
model = ort.InferenceSession("model.onnx", options, providers=["CPUExecutionProvider"])
fields = {"input_ids": "ids", "attention_mask": "attention_mask", "token_type_ids": "type_ids"}

def embed(texts):
    tokens = tokenizer.encode_batch(texts)
    inputs = {p.name: np.asarray([getattr(t, fields[p.name]) for t in tokens], dtype=np.int64)
              for p in model.get_inputs()}
    hidden = model.run(None, inputs)[0]
    mask = inputs["attention_mask"][:, :, None]
    vectors = (hidden * mask).sum(1) / np.maximum(mask.sum(1), 1)
    return (vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-12)).tolist()

class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.reply(200 if self.path == "/health" else 404, {"ready": self.path == "/health"})

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.path != "/embed" or not 0 < size <= 100000:
                return self.reply(400, {"error": "Invalid request"})
            texts = json.loads(self.rfile.read(size))
            if not isinstance(texts, list) or not 1 <= len(texts) <= 16 or any(
                not isinstance(t, str) or not t or len(t) > 3000 for t in texts
            ):
                return self.reply(400, {"error": "Invalid texts"})
            self.reply(200, {"vectors": embed(texts)})
        except (ValueError, TypeError):
            self.reply(400, {"error": "Invalid request"})

HTTPServer(("0.0.0.0", 8090), Handler).serve_forever()
