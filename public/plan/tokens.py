# /// script
# dependencies = ["tiktoken"]
# ///
import json
import tiktoken

encoder = tiktoken.get_encoding("cl100k_base")
card = {"card": "青叶", "prints": 2}
samples = [
    "青叶卡每月免费打印两次。",
    "The Qingye card includes two free prints per month.",
    json.dumps(card, ensure_ascii=False, separators=(",", ":")),
    json.dumps(card, ensure_ascii=False, indent=2),
]
for sample in samples:
    ids = encoder.encode(sample)
    assert encoder.decode(ids) == sample
    print(len(ids), repr(sample), ids)
