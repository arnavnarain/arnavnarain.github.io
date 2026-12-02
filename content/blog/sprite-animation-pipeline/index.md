---
title: "Mocap In, Pixel Art Out"
date: 2026-11-29
draft: false
tags: ["game dev", "pixel art", "animation", "motion capture", "godot"]
summary: "One of my side projects is a tennis game: a retro-inspired, pixelated game. It's let me push the boundaries to see how far AI can go."
---

{{< figure src="pipeline-serve.png" alt="One frame of the serve at each stage: a motion-capture mannequin, the video model's version of our character, the 64px palette sprite, the sprite with the racket placed, and the sprite recoloured" caption="One moment of the serve through every stage: motion capture, video model, pixel sprite, racket, recolour." >}}

AI today is very good at writing code, designing systems, and working in the traditional SWE world. Recently, I've been experimenting with how it holds up for making games.

I'm currently working on many different things (a lot of which won't see the light of day). One of them is a tennis game: a retro-inspired, pixelated game. I've been using it to push the boundaries and see how far AI can go, especially when it comes to drawing art with tools like [PixelLab](https://www.pixellab.ai/).

One issue we ran into while using AI exclusively to generate the sprites was that, out of the box, PixelLab doesn't know what's in front of what. It will draw things that shouldn't be visible in a particular frame. For example, when we tried to draw a forehand animation, PixelLab kept drawing the arm even when it was behind the player's back. It has no concept of things that should vanish when they're layered behind one another.

{{< figure src="arm-on-top.png" alt="Three attempts at a forehand seen from behind, where the swinging arm is drawn across the player's back in most frames" caption="Three attempts at a forehand from behind. The swinging arm keeps getting drawn on top of the body." >}}

PixelLab does have an optional per-joint depth (0 to 255, where 128 is the body's center and higher is nearer the camera). We tried reading the backhand's joints from a motion capture take (more on that below), projecting them through the near-player camera, and sending PixelLab each joint's x/y position, a depth based on its distance in front of or behind the hips, and a draw order sorted by depth. The arm now passed in front of the body correctly, but it introduced new problems: the frames were softer and simpler than ours, and the head turned to show the face in profile mid-swing.

{{< figure src="pixellab-depth-vs-shipped.png" alt="Three rows of an eight-frame backhand from behind: the shipped mocap-and-video-model version, PixelLab with per-joint depth, and PixelLab without depth" caption="Top: the shipped backhand (motion capture + video model). Middle: PixelLab re-run with per-joint depth from the motion capture; the arms are now correctly in front of the body, but the head turns and the frames are softer. Bottom: the earlier no-depth attempt, with the arm drawn over the back." >}}

The problem with using AI for advanced animations is that you really have no control over what it generates. You can add more specifications to the prompt, but often that just pollutes it, and the AI drops some of the parameters you give it.

So we put together our own pipeline: motion capture for the movement, a video model to put our character into it, a script to snap it back to pixel art, and a hand-placed racket on top. After some research, I found that each of these pieces exists on its own, but I couldn't find anyone combining them quite like this. It ended up being a good mix of human and AI input, which is a cool area of the frontier: AI isn't 100% there yet, and the models can't one-shot this.

First, the motion capture. I purchased a motion capture set that recorded various shots, like a forehand, a backhand, a side-to-side run, and some lower take-back groundstrokes. Then we rendered them in Godot and filmed them from two cameras.

{{< figure src="mocap-both-views.png" alt="Grid of mannequin frames for forehand, backhand and serve, each filmed from behind and from the front" caption="The same motion-capture take filmed from behind and in front: forehand, backhand, serve. Ignore the misplaced rackets, they only exist in motion capture." >}}

This gave us a reference video, which we used as a template to apply to our characters. Using Kling 2.6 motion control, we took the rendered clips plus our character's starting image and produced a video of our character doing that motion. The cost was about 21 cents for a 3-second clip.

{{< figure src="video-model-both-views.png" alt="Grid of frames of our character on a green background performing forehand, backhand and serve, from behind and from the front" caption="What the video model produced from those clips: our character, in both views." >}}

Then we just needed a simple Python script. It sampled the videos onto the exact 64-pixel grid of the original sprite, snapped every pixel back to the character's palette, and kept hard alpha.

Finally, there was one last layer: the racket. AI couldn't easily work out how the racket should sit in each frame of the animation. And we needed the racket to be interchangeable, so players can unlock different racket sprites and see them on whatever character they're using.

So I had AI build a small browser tool called the Racket Placer. It let me go through the animation and place the racket in a particular orientation, choosing from three perspectives: face-on, angled, or edge-on. That let me use my own human intuition to fill in the gaps AI couldn't, and that completed the animations.

{{< figure src="racket-placer.jpg" alt="The racket placer tool in a browser, showing a serve frame with a racket being positioned above the player's head, a row of animation tabs, and frame thumbnails" caption="The Racket Placer: per-frame racket placement in the browser." >}}

In game, a shader swaps the colours on the sprite (skin, hair, kit, and racket), and we can swap in a completely different racket design, because every design reuses the grip points and angles we set in the Racket Placer. One set of frames covers every look, and no AI runs in the game itself.

We can also add new body types and reuse the same animations. A new body only needs the video step re-run (about 21 cents per clip), with the same motion capture, filming, and racket placements, so every animation moves exactly the same regardless of body type.

{{< figure src="recolour-four-looks.png" alt="Four players in the ready stance with different skin, hair, shirt, shorts and racket colours" caption="One set of frames, four looks, recoloured at runtime." >}}

{{< figure src="final-in-game.png" alt="Both players on court going through ready, forehand, backhand, serve and four run directions" caption="Final: both players through ready, strokes and runs. Don't mind the wonky eyes, we fixed those after :)" >}}
