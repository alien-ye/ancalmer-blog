"""Send a full daily snapshot to Ancalmer using only Python's standard library."""

import json
import os
import urllib.error
import urllib.request


def send_snapshot(snapshot):
    """Return 204 after GitHub accepts the event; publication is asynchronous."""
    token = os.environ.get("FINANCE_GITHUB_TOKEN")
    if not token:
        raise RuntimeError("Set FINANCE_GITHUB_TOKEN in the bot environment")
    body = json.dumps(
        {"event_type": "finance_snapshot", "client_payload": {"snapshot": snapshot}},
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")
    if len(body) > 60 * 1024:
        raise ValueError("Snapshot exceeds 60 KiB")
    request = urllib.request.Request(
        "https://api.github.com/repos/alien-ye/ancalmer-blog/dispatches",
        data=body,
        method="POST",
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": "Bearer " + token,
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
            "User-Agent": "ancalmer-finance-bot",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            if response.status != 204:
                raise RuntimeError("Unexpected GitHub status: " + str(response.status))
            return response.status
    except urllib.error.HTTPError as error:
        raise RuntimeError("GitHub rejected the event, HTTP " + str(error.code)) from None


if __name__ == "__main__":
    import sys

    if len(sys.argv) != 2:
        raise SystemExit("Usage: python finance_sender.py snapshot.json")
    with open(sys.argv[1], encoding="utf-8") as snapshot_file:
        result = send_snapshot(json.load(snapshot_file))
    print("HTTP", result, "— accepted; check the workflow or public data for publication")
