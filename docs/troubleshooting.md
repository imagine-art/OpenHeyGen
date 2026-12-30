# Troubleshooting

**Keep your projects safe before troubleshooting.** Clearing site data removes work stored in the browser. If a project still opens, [save an editable copy](getting-started.md#save-an-editable-copy) before changing browsers or moving to another version.

## My projects are missing

Open the same browser profile and address you used to create them. The website, desktop launcher, development server and avatar runner have separate storage. Even `localhost` and `127.0.0.1` use different storage, as do different ports on the same computer.

1. In **Projects**, clear the search and filters, check folders and open **Trash**. Use **Restore** for a project you moved there.
2. If you find the project at another address, open its menu and choose **Export**. At your new address, use **Projects → Import** and select the JSON file.
3. If the browser's site data was deleted, look for a downloaded backup. OpenHeyGen has no cloud copy to restore. A finished MP4 or WebM can be used as media, but it cannot restore editable scenes.

**The file is too large.** The project file limit is 350 MB including embedded media. Duplicate the original, split the scenes across copies and remove unused large tracks from each copy. A `.render.json` file is for the [render command](../apps/runner/README.md#render-a-saved-studio-job), so use a regular project export for **Import**.

## The model picker or provider shortcut is missing

The [studio-2026.12.29 package](https://github.com/imagine-art/OpenHeyGen/releases/tag/studio-2026.12.29) has an [earlier launcher](https://github.com/imagine-art/OpenHeyGen/blob/8951fb4/runtime/portable.py) and [model list](https://github.com/imagine-art/OpenHeyGen/blob/8951fb4/runtime/models.mjs). For automatic Z-Image Turbo setup or **Start with provider**, use a release that lists those additions or [run the launcher from source](local-models.md#run-the-latest-launcher-from-source).

- Extract the whole desktop package for your operating system and processor. If your system blocks the unsigned script, use the [web studio](https://imagine-art.github.io/OpenHeyGen/) or the source setup.
- If the launcher says OpenHeyGen is already running, return to the first window or stop it with Ctrl+C before starting another. If the browser did not open, copy the address printed in the terminal.
- On the website, use **AI Sources → Images**. The hosted editor needs [manual pairing](local-models.md#pair-the-web-studio-manually) to reach a local model.

## The runner will not connect

| Connection | Where to check |
| --- | --- |
| Desktop launcher | Open the address printed by the launcher, normally `http://127.0.0.1:4933/`. Keep its terminal open. Pairing is automatic there. |
| Standalone image runner | Check that `node runtime/server.mjs` is running on port 8789. Use the current **Pairing token** under **Image creation**. Pair again after a runner restart or a hosted page reload. |
| Voice or talking-photo runner | Open the runner's address, normally `http://127.0.0.1:7717/`. Under **Voice** or **Animation**, use **Local runner → Token** and the **Access token** from its terminal. |

If you declined local network access, allow it in the browser's site settings for the trusted studio and reconnect. You can also open the runner's own editor where available. For a custom site, set `STUDIO_ORIGIN` on the image runner or use `--allow-origin` on the avatar runner. Supply the exact site origin without a path. See [self-hosting](self-hosting.md).

## ComfyUI is open but the model is missing

1. Finish setup in the ComfyUI window. When the launcher starts ComfyUI, it checks every two seconds for up to 30 attempts. Choose **Check again** if startup took longer. After a new installation, reopen OpenHeyGen.
2. Go to **AI Sources → Advanced → Image creation → ComfyUI**. Choose **Refresh status** and check the detected memory, free space and **Installed checkpoint** list.
3. If the folder or address is wrong, set `COMFYUI_DIR` to the folder **containing** `models/checkpoints` and `COMFYUI_URL` to the local HTTP address before restarting the launcher or runner. The launcher checks ports 8188 and 8000. The standalone runner defaults to 8188.
4. If a download stopped, check the connection and [free disk requirements](local-models.md#check-memory-and-disk-space). Refresh ComfyUI before retrying. If generation runs out of memory, close other GPU applications and try **Draft**.

**Full resolution is missing or returns the wrong size.** Check that **Full detail** and the recommended Z-Image Turbo model are selected. Update the launcher if it returns a draft at the larger setting. Local video has [separate model requirements](../runtime/workflows/VIDEO.md).

## My presenter is still or generation is blocked

Open **Generate** in Studio and choose **Fix** beside the affected scene.

- For an illustration, select **Still photo** and turn on **Avatar → Voice animation**. Attach a recording or choose a voice, then generate the scene. For a real photo, connect a [talking-photo plugin](local-models.md#connect-a-voice-or-talking-photo-model) or a [supported provider](provider-keys.md).
- If **Local runner** connects but a task is missing, check the **Voices**, **Talking photo** and **Plugins not loaded** lines in its terminal. Replace any remaining `FILL_IN` settings and restart the runner.
- After importing a project, confirm photo permissions in **Avatars** and use the warning beside each recording to confirm its voice. Only confirm permissions you have. Withdrawing photo permission in Identity Vault leaves existing exports unchanged.

## A paid request was interrupted

**Check the provider's job history before sending again.** A lost connection or cancellation can leave a billable job running. For a tracked scene, reopen the project and choose **Generate**. Studio can collect an existing job when the provider supports it and a job ID was saved. **Send again** can create another charge. Check image runner requests in your provider account before retrying.

Paid video, lip sync, face swap and portrait jobs sent to fal through your computer are remembered in this browser until the file arrives. After a reload or a failed download, connect the runner again and send the same files, description and settings. Studio offers to collect the earlier result without a new charge. It keeps the job number, the time and a digest of the request, never your files or description.

If a key works in **Test connection** but generation fails, check the account's credit, model access and allowed sites. For a compatible server, confirm the address, allowed browser origin and supported model names in [provider settings](provider-keys.md#provider-settings-and-data).

## Export stopped or MP4 is unavailable

Keep the studio tab visible and the computer awake. WebM can be encoded frame by frame where the browser supports it; other formats record in real time and pause while the tab is hidden. Complete any scenes that need fixing. If the browser cannot encode MP4, use WebM. If it has no storage space for a copy, select **Download** as soon as the result appears.

## What still needs verification

The project has recorded browser results for [pixel art](local-runs/pixel.png), [speech](local-runs/speech.wav) and a [composed postcard](local-runs/postcard.mp4), plus a [local Z-Image Turbo picture](local-runs/image.png). The postcard combines audio and artwork in the browser.

End-to-end verification is still open for local Wan video generation, SmolLM2 writing, Whisper transcription, a talking-photo plugin, the separate ACE-Step service, Colab GPU execution and live paid accounts. Windows and Linux launcher behavior and local network permissions on the deployed site also need confirmation.

For more help, see [Support](../SUPPORT.md). Include the browser, operating system, launch method and exact error. Remove keys, tokens and private media from anything you share.

[Manual](README.md) · [Local models](local-models.md) · [Provider keys](provider-keys.md)
