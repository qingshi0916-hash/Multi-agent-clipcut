# Agent Relay

I built an approval step into a video editor so a person can inspect the source interval before rendering. This repository contains a working browser edition, a recording of the original local editor and a runnable Python excerpt.

## Try a cut

Open the clip editor from the project home page. With the included coffee footage, choose **Try the recorded cut**, then **Approve & export**. The range from the original editing session is 7.04–13.04 seconds. The browser renders a new file from that source. You can change either time and export again.

Under **Run trace**, open **Original coffee run** to see the four roles from the archived session. Click the still at 10.24 seconds to check the midpoint against the source. **This session** lists the preview, manual changes, approval and export that happen in your tab. The [41-second walkthrough](media/trace-walkthrough.mp4) shows the complete path with English and Chinese captions.

For a fresh model suggestion, choose a video of up to two minutes and describe the moment you want. Under **Model connection**, enter your provider's HTTPS API base URL (including its API version path), vision model ID and a temporary key. Click **Suggest a cut**, review the start and end times, then approve the export. The provider must accept browser requests from this site and support the Chat Completions API with JPEG image inputs. You can also set the times yourself.

The live trace shows the brief, frame sampling, the request, the returned decision and any referenced frame numbers. Click a frame number to seek the source. The model can also explain why it could not propose a cut. Editing the brief clears the previous selection.

Your browser sends the editing brief and nine timestamped frames directly to the selected provider. The original file stays on your device. The page keeps the key in memory for the tab and uses no analytics or external scripts. The model can miss actions between frames and cannot hear the soundtrack. The export keeps the source audio unless you select **Mute**. Use a current desktop Chrome or Edge for the best codec support. The editor tries MP4 first and WebM when the browser needs another codec.

## About the original editor

In the [23-second recording](media/demo.mp4), a model proposes cuts for a person to approve. FFmpeg exports the result and a reviewer checks the decoded frames. Both [the earlier](media/earlier.mp4) and [the revised export](media/revised.mp4) run six seconds. The first ends mid-pour. In the second, the final 30 frames show the foam after the spout leaves. Those are two development runs on the same source. I changed how candidates are selected and which frames the reviewer sees.

The [Python excerpt](code_sample.py) includes three selection functions and two regression checks. Run `python code_sample.py` with Python 3. The browser edition uses a single vision request and exports one continuous interval on the visitor's device.

## Run or publish

Run `python -m http.server 8000 --bind 127.0.0.1` in this folder and open `http://127.0.0.1:8000`. The editor uses JavaScript modules and browser media APIs. Serve it over HTTPS or localhost.

For GitHub Pages, upload this folder's contents to the repository root, keeping `media/` and `vendor/` intact. Under **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, **main**, **/(root)** and **Save**. Once deployment finishes, use **Visit site**. [GitHub's publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Credits

The coffee footage and derived edits use [Pexels video 6932326](https://videos.pexels.com/video-files/6932326/6932326-hd_1920_1080_25fps.mp4) under the [Pexels License](https://www.pexels.com/license/). Browser encoding and container handling use the unmodified [Mediabunny 1.66.5 browser bundle and corresponding source](https://www.npmjs.com/package/mediabunny/v/1.66.5), distributed under [MPL 2.0](vendor/Mediabunny-LICENSE.txt).
