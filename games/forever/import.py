"""Run with a Skillwright checkout as argument. Only extract data, never evaluate Lua."""
import json
import re
import sys
from pathlib import Path

root = Path(sys.argv[1])
build = "1.60.1.71346"


def lines(name):
    data = (root / "Data" / (name + ".lua")).read_text()
    assert f"Build {build}," in data
    return data.splitlines()


groups = [list(map(int, re.findall(r"-?\d+", line))) for line in lines("Disenchant")
          if line.startswith("    {")]
recipes = []
skill = None
for line in lines("Recipes"):
    header = re.match(r'    \[(\d+)\] = \{ "', line)
    if header:
        skill = int(header[1])
    if skill not in (197, 333) or not line.startswith("        { ") or " -- " not in line:
        continue
    fields = line.split("{ ")
    if len(fields) < 3:
        continue
    spell, item, count, rank = map(int, fields[1].split(", ")[:4])
    if not item:
        continue
    parts = list(map(int, re.findall(r"\d+", fields[2].split("}")[0])))
    assert len(parts) % 2 == 0 and parts and count
    recipes.append(dict(skill=skill, spell=spell, id=item, quantity=count, rank=rank,
                        name=line.split("-- ")[-1], inputs=list(zip(parts[::2], parts[1::2]))))

items = {}
for line in lines("Items"):
    row = re.match(r'    \[(\d+)\] = \{ (.+?) \},  -- (.+)', line)
    if row:
        items[int(row[1])] = row[3]
ids = {i for recipe in recipes for i, _ in recipe["inputs"]}
assert len(groups) == 54 and len(recipes) > 200
with Path(__file__).with_name("catalog.json").open("w") as out:
    for key, values in [("groups", groups), ("recipes", recipes),
                        ("names", {i: items[i] for i in sorted(ids) if i in items})]:
        if key == "groups":
            out.write('{"build":"' + build + '",\n')
        out.write(json.dumps(key) + ':')
        if isinstance(values, list):
            out.write('[\n' + ',\n'.join(map(json.dumps, values)) + '],\n')
        else:
            out.write(json.dumps(values, indent=2) + '}\n')
