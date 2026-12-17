"""Interactive local deployment. Keep credentials out of arguments and the repo."""

import getpass
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

DISCOVER = """
query AncalmerTeams {
  teams(first:50) {
    nodes {
      id key name activeCycle { number }
      labels(first:2, filter:{name:{eq:"ancalmer-public"}}) {nodes {id}}
    }
  }
}
"""


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("Unexpected redirect")


def discover(key):
    req = urllib.request.Request(
        "https://api.linear.app/graphql",
        data=json.dumps({"query": DISCOVER}).encode(),
        headers={"Authorization": key, "Content-Type": "application/json"},
    )
    with urllib.request.build_opener(NoRedirect).open(req, timeout=15) as response:
        result = json.load(response)
    if result.get("errors"):
        raise ValueError("Linear query failed")
    return result["data"]["teams"]["nodes"]


def prepare():
    issuer = input("Cloudflare Access 团队地址（https://xxx.cloudflareaccess.com） ").strip().rstrip("/")
    audience = input("edit.ancalmer.com 的 Application Audience (AUD) ").strip()
    owner = input("Access 允许登录的个人邮箱 ").strip()
    if not re.fullmatch(r"https://[a-z0-9-]+\.cloudflareaccess\.com", issuer) or not audience or "@" not in owner:
        sys.exit("请核对 Access 配置。")
    read = getpass.getpass("Linear 只读密钥（隐藏输入） ").strip()
    try:
        teams = discover(read)
    except (OSError, KeyError, ValueError, TypeError):
        sys.exit("无法读取 Linear，检查只读密钥、团队权限和网络。")
    for team in teams:
        print(team["key"], team["name"])
    choice = input("输入要公开的团队 Key ").strip().upper()
    matches = [team for team in teams if team["key"] == choice]
    if len(matches) != 1:
        sys.exit("未匹配唯一团队。")
    team = matches[0]
    labels = team["labels"]["nodes"]
    if len(labels) != 1:
        sys.exit("请在该团队创建唯一的 ancalmer-public 标签，再重新运行。")
    if not team["activeCycle"]:
        print("尚未启用当前 Cycle，只能先添加待排期任务。")
    write = getpass.getpass("Linear 创建与更新任务的密钥（隐藏输入） ").strip()
    if not write or not read or write == read:
        sys.exit("请使用不同的读写密钥。")
    bot = input("可选的 Access Service Token Client ID（回车禁用 bot） ").strip()
    return {
        "ACCESS_ISSUER": issuer, "ACCESS_AUD": audience, "OWNER_EMAIL": owner,
        "LINEAR_READ_KEY": read, "LINEAR_WRITE_KEY": write,
        "LINEAR_TEAM_ID": team["id"], "PUBLIC_LABEL_ID": labels[0]["id"],
        "BOT_CLIENT_ID": bot or "disabled",
    }


def main():
    if not sys.stdin.isatty():
        sys.exit("请在自己的交互式终端中运行。")
    os.chdir(Path(__file__).resolve().parents[1])
    values = prepare()
    print("部署到 edit.ancalmer.com 和 plan-data.ancalmer.com。")
    print("带 ancalmer-public 的任务标题、项目名、周期、状态和时间将对所有人可见。")
    if input("输入 deploy 继续，其他输入退出 ").strip() != "deploy":
        return
    with tempfile.TemporaryDirectory(prefix="ancalmer-") as folder:
        path = Path(folder) / "settings.json"
        with path.open("x", encoding="utf-8") as file:
            json.dump(values, file)
        subprocess.run(["pnpm", "exec", "wrangler", "deploy", "--secrets-file", str(path)], check=True)


if __name__ == "__main__":
    main()
