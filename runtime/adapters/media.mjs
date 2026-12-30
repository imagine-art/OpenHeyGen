// Only these reviewed operations can be submitted. Keep endpoint IDs and provider credentials server-side.
export const endpoints = {
  recast: 'fal-ai/kling-video/o1/video-to-video/edit',
  lipsync: 'fal-ai/sync-lipsync/v2',
  lipsyncPro: 'fal-ai/sync-lipsync/v2/pro',
  film: 'fal-ai/wan/v2.2-a14b/text-to-video',
  animate: 'fal-ai/wan/v2.2-5b/image-to-video',
  portrait: 'fal-ai/qwen-image-edit-plus',
  cinematic: 'fal-ai/ltx-2.3/image-to-video',
  speech: 'fal-ai/kokoro/american-english',
  train: 'fal-ai/flux-lora-fast-training',
  mesh: 'fal-ai/trellis',
  remove: 'fal-ai/birefnet/v2',
  style: 'fal-ai/flux-lora',
}

function dataFile(data, pattern) {
  if (typeof data !== 'string' || !pattern.test(data)) throw Error('Select a compatible file.')
  const [prefix, payload] = data.split(',')
  return new Blob([Buffer.from(payload, 'base64')], { type: prefix.slice(5, -7) })
}
function buildInput({
  kind,
  prompt,
  source,
  ratio,
  voice,
  trigger,
  steps,
  rights,
  path,
  duration,
  frames,
  resolution,
  video,
  audio,
  people,
  facesOnly = false,
  keepAudio = true,
  syncMode = 'cut_off',
  lipModel = 'lipsync-2',
}) {
  const sync = kind === 'lipsync' || kind === 'lipsyncPro'
  if (kind === 'recast' || sync) {
    if (rights !== true) throw Error('Confirm permission for all faces and voices in the clip.')
    const clip = dataFile(
      video,
      kind === 'recast'
        ? /^data:video\/(?:mp4|quicktime);base64,/
        : /^data:video\/(?:mp4|quicktime|webm);base64,/,
    )
    // The SDK names bare QuickTime blobs ".quicktime". The video editor needs a .mov file.
    const video_url = clip.type === 'video/quicktime' ? new File([clip], 'clip.mov', { type: clip.type }) : clip
    const limit = 11 * 1024 * 1024
    if (sync) {
      if (!['cut_off', 'loop', 'bounce', 'silence', 'remap'].includes(syncMode))
        throw Error('Choose how to match the length of your recording.')
      if (!['lipsync-2', 'lipsync-2-pro'].includes(lipModel)) throw Error('Choose one of the lip sync models.')
      const audio_url = dataFile(audio, /^data:audio\/(?:wav|mpeg|mp4|ogg|aac);base64,/)
      if (!clip.size || !audio_url.size || clip.size + audio_url.size > limit)
        throw Error('Choose a video and recording under 11 MB combined.')
      // The dedicated Pro endpoint has a fixed model. The standard endpoint takes either model.
      return { video_url, audio_url, sync_mode: syncMode, ...(kind === 'lipsync' && { model: lipModel }) }
    }
    if (typeof facesOnly !== 'boolean' || typeof keepAudio !== 'boolean') throw Error('Check the video edit options.')
    if (!Array.isArray(people) || !people.length || people.length > 3)
      throw Error('Select one to three people.')
    if (typeof prompt !== 'string' || prompt.length > 1000) throw Error('Use up to 1,000 extra characters.')
    const lines = []
    const image_urls = people.map((person, index) => {
      if (person?.rights !== true) throw Error('Confirm permission for every reference portrait.')
      if (typeof person.target !== 'string' || !person.target.trim() || person.target.length > 300)
        throw Error('Describe who to replace in up to 300 characters.')
      const who = person.target.trim()
      lines.push(facesOnly
        ? 'Change only the face of ' + who + ' to the face in @Image' + (index + 1) + '.'
        : 'Replace ' + who + ' with the person in @Image' + (index + 1) + '.')
      return dataFile(person.image, /^data:image\/(?:png|jpeg|webp);base64,/)
    })
    if (!clip.size || image_urls.some(file => !file.size) || image_urls.reduce((n, file) => n + file.size, clip.size) > limit)
      throw Error('Choose a video and portraits under 11 MB combined.')
    if (facesOnly) lines.push('Preserve expressions, gestures, clothing, lighting, background and everyone else.')
    return { video_url, image_urls, prompt: [...lines, prompt].join(' ').trim(), keep_audio: keepAudio }
  }
  if (
    ['film', 'animate', 'speech', 'style', 'portrait', 'cinematic'].includes(kind) &&
    (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000)
  )
    throw Error('Write a prompt of up to 2000 characters.')
  if (kind === 'train') {
    if (rights !== true || !/^[a-z0-9_]{2,32}$/i.test(trigger || '') || ![500, 1000, 1500].includes(steps))
      throw Error('Check dataset rights, trigger and training steps.')
    return {
      images_data_url: dataFile(source, /^data:application\/zip;base64,UEs/),
      trigger_word: trigger,
      is_style: true,
      steps,
    }
  }
  if (kind === 'speech') {
    if (!['af_heart', 'af_bella', 'am_michael', 'am_echo'].includes(voice)) throw Error('Select a voice.')
    return { prompt, voice }
  }
  if (kind === 'style') {
    if (typeof path !== 'string' || !/^https:\/\/(?:[\w-]+\.)*fal\.media\//.test(path))
      throw Error('Use the fal.media weights link from your training job.')
    return { prompt, loras: [{ path, scale: 1 }] }
  }
  const image = kind !== 'film' ? dataFile(source, /^data:image\/(?:png|jpeg|webp);base64,/) : null
  if (kind === 'portrait' || kind === 'cinematic') {
    if (rights !== true) throw Error('Confirm permission to edit and send this portrait.')
    if (kind === 'portrait') return { prompt, image_urls: [image], image_size: 'square_hd', output_format: 'png' }
    if (!['16:9', '9:16'].includes(ratio) || ![6, 8, 10].includes(duration)) throw Error('Choose a supported shape and duration.')
    return { prompt, image_url: image, duration, aspect_ratio: ratio, resolution: '1080p', generate_audio: false }
  }
  if (kind === 'remove' || kind === 'mesh') return { image_url: image }
  if (!['16:9', '9:16', '1:1'].includes(ratio)) throw Error('Invalid ratio.')
  const sizes = image ? ['580p', '720p'] : ['480p', '580p', '720p']
  if (resolution !== undefined && !sizes.includes(resolution)) throw Error('Unsupported resolution.')
  if (frames !== undefined && ![49, 81, 129, 161].includes(frames)) throw Error('Unsupported frame count.')
  return {
    prompt,
    aspect_ratio: ratio,
    ...(image && { image_url: image }),
    ...(frames && { num_frames: frames, frames_per_second: 16 }),
    ...(resolution && { resolution }),
  }
}

export async function runMedia(request, client) {
  const { kind, action, requestId } = request
  if (!Object.hasOwn(endpoints, kind) || typeof kind !== 'string') throw Error('Unsupported media task.')
  const endpoint = endpoints[kind]
  if (action === 'submit') {
    if (request.confirmed !== true) throw Error('Confirm provider charges before sending.')
    const input = buildInput(request)
    // Only a refusal proves nothing was started. After any other fault fal may have the job,
    // so reply without a number and the studio asks for the queue to be checked first.
    const job = await client.queue.submit(endpoint, { input }).catch(error => {
      if (error?.status >= 400 && error.status < 500 && error.status !== 408) throw error
    })
    return { requestId: job?.request_id }
  }
  if (!/^[a-z0-9_-]{1,128}$/i.test(requestId || '')) throw Error('Invalid request ID.')
  const params = { requestId }
  if (action === 'cancel') {
    await client.queue.cancel(endpoint, params)
    return { status: 'Cancellation requested' }
  }
  if (action !== 'status') throw Error('Unknown media action.')
  const { status } = await client.queue.status(endpoint, params)
  if (status !== 'COMPLETED') return { status }
  // A finished job with 422 has no result to wait for. Other errors can pass, so the studio keeps its job number.
  const reply = await client.queue.result(endpoint, params).catch(error => {
    if (error?.status !== 422) throw error
  })
  if (!reply) return { status: 'FAILED' }
  const { data } = reply
  const output = {
    train: data.diffusers_lora_file,
    mesh: data.model_mesh,
    film: data.video,
    recast: data.video,
    lipsync: data.video,
    lipsyncPro: data.video,
    animate: data.video,
    cinematic: data.video,
    portrait: data.images?.[0],
    speech: data.audio,
    remove: data.image,
    style: data.images?.[0],
  }[kind]
  if (!/^https:\/\//.test(output?.url)) throw Error('Result unavailable. Check the provider queue.')
  return { status, url: output.url }
}
export default {
  id: 'media',
  contract: 'fal-media/1',
  version: '1.0.0',
  async run(input, env) {
    if (input.action === 'availability') return { configured: Boolean(env.FAL_KEY) }
    if (!env.FAL_KEY) throw Error('Set FAL_KEY on your paired runner.')
    const { createFalClient } = await import('@fal-ai/client')
    return runMedia(input, createFalClient({ credentials: env.FAL_KEY, retry: { maxRetries: 0 } }))
  },
}
