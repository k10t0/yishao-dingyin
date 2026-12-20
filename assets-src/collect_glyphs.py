from pathlib import Path

root = Path(__file__).resolve().parent.parent
chars = set(" 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,:;!?+-×÷=%()[]{}<>/\\|'\"`~@#$^&*_")
chars.update("，。！？；：、（）【】《》“”‘’…—·→↗←↑↓★☆✦•～＋－％／＝")
for path in [root / "index.html", *sorted((root / "src").rglob("*.ts")), *sorted((root / "src").rglob("*.css"))]:
    text = path.read_text(encoding="utf-8")
    chars.update(ch for ch in text if ord(ch) >= 0x20 and ch not in "\n\r\t")
# 常用备用字，方便后续微调文案时不用立刻重做字体。
chars.update("一二三四五六七八九十百千万零勺饭食打端稳准狠抖手香鲜汤菜米饭番茄炒蛋麻婆豆腐实习窗口小炒硬菜午高峰加餐日天周月年同学师傅阿姨叔叔谢谢辛苦慢快来去上下左右中大小多少好坏真棒新手毕业卡片成绩分享战绩复制下载图片保存长按今日一勺标准挑战练习减动效重置进度音关闭开启设置玩法说明确认取消继续回到主页开始")
text = "".join(sorted(chars))
(root / "assets-src" / "glyphs.txt").write_text(text, encoding="utf-8")
print("chars", len(text))
