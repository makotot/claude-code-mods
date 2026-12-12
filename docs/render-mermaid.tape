# Takes a screenshot of the render-mermaid pane drawing a flowchart Claude wrote, for the README.
# From the repository root:
#   vhs docs/render-mermaid.tape
#   ffmpeg -y -i docs/render-mermaid-raw.png -vf "crop=697:450:895:22" docs/render-mermaid.png
# The crop keeps the pane alone, so nothing of the local setup (paths, status line) is in the screenshot.
Output docs/render-mermaid-raw.gif
Set Shell zsh
Set FontSize 14
Set Width 1600
Set Height 900
Set Padding 16
Set TypingSpeed 40ms

Hide
Type "clear && claude --plugin-dir ./render-mermaid" Enter
Sleep 8s
Type "Reply with only one small mermaid code block and no prose, no loops: a flowchart TD of a pull request (opened, CI, a review decision, then merged or closed)."
Sleep 500ms
Enter
Sleep 60s
Type "/render-mermaid"
Sleep 500ms
Enter
Sleep 3s
Screenshot docs/render-mermaid-raw.png
