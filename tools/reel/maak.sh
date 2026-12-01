#!/bin/bash
# Put the recorded frames together: 1080 x 1920, 30 frames a second, with a silent sound track (some players want one)
cd "$1/reel" || exit 1
ffmpeg -y -loglevel error -f concat -safe 0 -i frames.txt -f lavfi -i anullsrc=channel_layout=stereo:sample_rate=44100 \
  -vf "fps=30,format=yuv420p" -c:v libx264 -preset slow -crf 17 -profile:v high -level 4.1 -movflags +faststart \
  -c:a aac -b:a 96k -shortest "$2"
ffprobe -v error -show_entries format=duration,size -show_entries stream=codec_name,width,height,r_frame_rate -of default=nw=1 "$2"
