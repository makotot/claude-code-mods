# Records the explain-in-motion pane playing the stages demo, for the README.
# From the repository root:
#   vhs docs/explain-in-motion.tape
#   ffmpeg -y -i docs/explain-in-motion-raw.gif -vf "crop=700:230:892:22,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse" docs/explain-in-motion.gif
# The crop keeps the pane alone, so nothing of the local setup (paths, status line) is in the GIF.
Output docs/explain-in-motion-raw.gif
Set Shell zsh
Set FontSize 14
Set Width 1600
Set Height 640
Set Padding 16
Set TypingSpeed 40ms

Hide
Type "clear && claude --plugin-dir ./explain-in-motion" Enter
Sleep 8s
Type "/explain-in-motion demo stages"
Sleep 500ms
Enter
Sleep 300ms
Show
Sleep 40s
