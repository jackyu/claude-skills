#!/usr/bin/env python3
"""把 MR 上還在等作者回覆的 reviewer 留言，照「主對話的準備」第 3 步的格式寫成 finding 檔。

用法：
  python3 -I prep-reviewer-findings.py --wt <worktree 絕對路徑> --project <GitLab 字面專案路徑> --mr <iid> [--note <note id> ...] [--dry-run]

- 待回的判定跟 ~/.claude/scripts/gitlab/mr-pending-notes.sh 一致：討論串沒 resolve、最後一則非系統留言不是 MR 作者、不是機器人帳號
- 帶 --note 時只收含這些 note 的討論串（note 不在待回清單會報錯，不默默略過）
- 每串收 MR 作者最後一則之後、別人寫的全部 note，原文照貼；不收作者自己的留言或導覽註解
- 不覆蓋既有檔案；成功時最後一行印 finding 檔絕對路徑，接著交給 /review-triage <那個路徑>
exit：0 成功／1 讀 GitLab 或 git 失敗／2 參數錯、沒有待回留言、檔案已存在
"""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.parse

BOT_PATTERN = re.compile(r"_bot_|^ai-|bot$")


def run(cmd, cwd=None):
    result = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if result.returncode != 0:
        sys.stderr.write(f"指令失敗：{' '.join(cmd)}\n{result.stderr}")
        sys.exit(1)
    return result.stdout


def glab_json(path, paginate=False):
    cmd = ["glab", "api"] + (["--paginate"] if paginate else []) + [path]
    out = run(cmd)
    if not paginate:
        return json.loads(out)
    # --paginate 每頁各印一個陣列，逐個解析後攤平
    decoder = json.JSONDecoder()
    items, idx = [], 0
    while idx < len(out):
        while idx < len(out) and out[idx].isspace():
            idx += 1
        if idx >= len(out):
            break
        page, idx = decoder.raw_decode(out, idx)
        items.extend(page)
    return items


def find_acceptance(main, branch):
    specs = os.path.join(main, ".claude", "specs")
    if not os.path.isdir(specs):
        return None
    for name in sorted(os.listdir(specs)):
        if not (name.startswith("acceptance-") and name.endswith(".md")):
            continue
        path = os.path.join(specs, name)
        with open(path, encoding="utf-8") as f:
            head = f.read(4000)
        m = re.search(r"<!-- acceptance:meta (\{.*?\}) -->", head)
        if not m:
            continue
        meta = json.loads(m.group(1))
        if meta.get("branch") == branch:
            return path, meta
    return None


def pending_threads(discussions, author):
    threads = []
    for d in discussions:
        notes = [n for n in d["notes"] if not n.get("system")]
        if not notes:
            continue
        resolvable = [n for n in notes if n.get("resolvable")]
        if resolvable and all(n.get("resolved") for n in resolvable):
            continue
        last = notes[-1]
        if last["author"]["username"] == author or BOT_PATTERN.search(last["author"]["username"]):
            continue
        last_author_idx = max((i for i, n in enumerate(notes) if n["author"]["username"] == author), default=-1)
        others = [n for n in notes[last_author_idx + 1:] if n["author"]["username"] != author]
        threads.append((d, others))
    return threads


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--wt", required=True)
    p.add_argument("--project", required=True)
    p.add_argument("--mr", required=True, type=int)
    p.add_argument("--note", type=int, action="append", default=[])
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()

    wt = os.path.abspath(a.wt)
    common = run(["git", "-C", wt, "rev-parse", "--path-format=absolute", "--git-common-dir"]).strip()
    main_dir = os.path.dirname(common)
    branch = run(["git", "-C", wt, "branch", "--show-current"]).strip()
    head = run(["git", "-C", wt, "rev-parse", "HEAD"]).strip()

    found = find_acceptance(main_dir, branch)
    if found:
        acceptance_path, meta = found
        key = meta["key"]
        spec_path = os.path.join(main_dir, ".claude", "specs", meta["spec"]) if meta.get("spec") else "無"
    else:
        acceptance_path, spec_path = "無", "無"
        key = "branch-" + branch.replace("_", "-")
    if not re.fullmatch(r"[a-z0-9-]+", key):
        sys.stderr.write(f"key 不合格式：{key}\n")
        sys.exit(2)

    enc = urllib.parse.quote(a.project, safe="")
    mr = glab_json(f"projects/{enc}/merge_requests/{a.mr}")
    author = mr["author"]["username"]
    web_url = mr["web_url"]
    target = mr["target_branch"]
    if mr["source_branch"] != branch:
        msg = f"worktree 的分支 {branch} 不是 MR 的 source branch {mr['source_branch']}，key 和 HEAD 會對到別張票\n"
        if not a.dry_run:
            sys.stderr.write(msg)
            sys.exit(2)
        sys.stderr.write("(dry-run 照樣印出) " + msg)
    discussions = glab_json(f"projects/{enc}/merge_requests/{a.mr}/discussions?per_page=100", paginate=True)

    threads = pending_threads(discussions, author)
    if a.note:
        wanted = set(a.note)
        threads = [(d, o) for d, o in threads if wanted & {n["id"] for n in d["notes"]}]
        covered = {n["id"] for d, _ in threads for n in d["notes"]}
        missing = sorted(wanted - covered)
        if missing:
            sys.stderr.write(f"這些 note 不在待回清單（已 resolve、作者已回、或不存在）：{missing}\n")
            sys.exit(2)
    if not threads:
        sys.stderr.write("沒有待回的 reviewer 留言\n")
        sys.exit(2)

    evidence = os.path.join(main_dir, ".claude", "verify-evidence", key)
    existing = [f for f in os.listdir(evidence)] if os.path.isdir(evidence) else []
    rounds = len([f for f in existing if re.fullmatch(r"review-triage-r\d+\.md", f)])
    n = rounds + 1
    out_path = os.path.join(evidence, f"review-findings-r{n}.md")
    if os.path.exists(out_path):
        sys.stderr.write(f"檔案已存在，不覆蓋：{out_path}\n")
        sys.exit(2)

    base = f"origin/{target}"
    lines = [
        f"# review-findings-r{n} — MR !{a.mr} reviewer 留言",
        "",
        "- 來源：reviewer",
        f"- MR iid：{a.mr}（{web_url}）",
        f"- 審查範圍：`{base}...HEAD`" if n == 1 else f"- 審查範圍：上一輪 HEAD..HEAD（上一輪 HEAD 見 review-triage-r{n - 1}.md 第一行 meta）",
        f"- worktree：{wt}",
        f"- base：{base}",
        f"- HEAD：{head}（MR head：{mr.get('sha')}）",
        f"- spec：{spec_path}",
        f"- 驗收清單：{acceptance_path}",
        f"- 產生方式：prep-reviewer-findings.py，待回判定同 mr-pending-notes.sh" + (f"；只收 --note {a.note}" if a.note else ""),
        "",
    ]
    for d, others in threads:
        first = d["notes"][0]
        pos = first.get("position") or {}
        where = f"{pos.get('new_path') or pos.get('old_path')}:{pos.get('new_line') or pos.get('old_line')}" if pos else "一般留言（沒有錨定行）"
        for note in others:
            lines += [
                f"## note {note['id']}",
                "",
                f"- discussion：{d['id']}",
                f"- 作者：{note['author']['username']}｜{note['created_at'][:16]}",
                f"- 位置：{where}",
                f"- 連結：{web_url}#note_{note['id']}",
                "",
                "原文：",
                "",
                "````",
                note["body"],
                "````",
                "",
            ]
    content = "\n".join(lines)

    if a.dry_run:
        sys.stdout.write(content + "\n")
        print(f"(dry-run) 會寫到：{out_path}")
        return
    os.makedirs(evidence, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(content)
    print(out_path)


if __name__ == "__main__":
    main()
