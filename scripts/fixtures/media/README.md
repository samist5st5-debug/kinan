Locally generated test media: 160x90 solid blue, two seconds, 400 Hz sine audio.
No third-party media. Production does not package scripts/fixtures.

Generate with FFmpeg (needed only to regenerate these committed test fixtures):

    ffmpeg -f lavfi -i color=c=blue:s=160x90:r=10 -f lavfi -i sine=frequency=400:sample_rate=44100 -t 2 -c:v libvpx -c:a libvorbis video.webm
    ffmpeg -f lavfi -i color=c=blue:s=160x90:r=10 -f lavfi -i sine=frequency=400:sample_rate=44100 -t 2 -c:v libx264 -g 10 -c:a aac -hls_time 1 -hls_list_size 0 -f hls index.m3u8
    ffmpeg -f lavfi -i color=c=blue:s=160x90:r=10 -f lavfi -i sine=frequency=400:sample_rate=44100 -t 2 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -g 10 -c:a aac -movflags +faststart video.mp4

video.mp4 (H.264 + AAC, the codecs WhatsApp Web uses) is used by scripts/media-runtime.js (npm run check:media).

reel-v.mp4 / reel-a.mp4 (fragmented video-only H.264 and audio-only AAC, used by scripts/media-save-runtime.js for
the Instagram-style streamed reel, bug 13):

    ffmpeg -f lavfi -i testsrc=size=160x284:rate=15 -t 2 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -b:v 300k -movflags frag_keyframe+empty_moov+default_base_moof reel-v.mp4
    ffmpeg -f lavfi -i sine=frequency=440:sample_rate=44100 -t 2 -c:a aac -b:a 64k -movflags frag_keyframe+empty_moov+default_base_moof reel-a.mp4

clip-frames.webm (used by scripts/media-clip-runtime.js, npm run check:media-clip): 12 s, 320x180, 25 fps, VP8 + Opus
(mono 48 kHz, a tone). Every frame writes its own number in the top 40 pixels as 10 blocks of 32 px, left to right from
the lowest bit, white = 1 (frame 75 = 3.000 s), and its time as text below. The check reads the first and last frame of a
saved clip back from those blocks, so it knows the exact frame the clip starts and ends on.
