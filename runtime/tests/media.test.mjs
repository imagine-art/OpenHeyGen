import test from 'node:test'
import assert from 'node:assert/strict'
import { runMedia, endpoints } from '../adapters/media.mjs'
import { modules } from '../modules.mjs'

test('all hosted tasks submit fixed endpoints and only expected fields to the SDK', async () => {
  const calls = []
  const client = {
    queue: {
      submit: async (endpoint, { input }) => {
        calls.push({ endpoint, input })
        return { request_id: 'sample' }
      },
    },
  }
  for (const [kind, endpoint] of Object.entries(endpoints)) {
    const data = {
      action: 'submit',
      kind,
      prompt: 'A bird',
      ratio: '16:9',
      voice: 'af_heart',
      confirmed: true,
      duration: 6,
      trigger: 'MY_STYLE',
      rights: true,
      steps: 500,
      path: 'https://fal.media/weights.safetensors',
      source: kind === 'train' ? 'data:application/zip;base64,UEsDBA==' : 'data:image/png;base64,YQ==',
      video: 'data:video/mp4;base64,YQ==',
      audio: 'data:audio/wav;base64,YQ==',
      people: [{ target: 'the speaker', image: 'data:image/png;base64,YQ==', rights: true }],
      arbitrary: 'discard',
    }
    assert.deepEqual(await runMedia(data, client), { requestId: 'sample' })
    assert.equal(calls.at(-1).endpoint, endpoint)
    assert.equal(calls.at(-1).input.arbitrary, undefined)
    if (kind === 'train') assert.equal(calls.at(-1).input.images_data_url.type, 'application/zip')
  }
  assert.equal(calls.length, 12)
})
test('media rejects unknown tasks, missing consent, invalid files and missing provider keys', async () => {
  const client = { queue: { submit: () => assert.fail('Unexpected submission') } }
  await assert.rejects(runMedia({ kind: 'unknown' }, client), /Unsupported/)
  await assert.rejects(runMedia({ kind: 'film', action: 'submit' }, client), /Confirm/)
  await assert.rejects(runMedia({ kind: 'train', action: 'submit', confirmed: true }, client), /rights/)
  await assert.rejects(
    runMedia({ kind: 'mesh', action: 'submit', confirmed: true, source: 'https://example.org' }, client),
    /compatible/,
  )
  await assert.rejects(modules.media.run({}, {}), /FAL_KEY/)
  assert.equal(typeof (await import('@fal-ai/client')).createFalClient, 'function')
})
test('status and cancellation preserve request ID without resubmitting', async () => {
  const calls = []
  const client = {
    queue: {
      status: async (endpoint, { requestId }) => {
        calls.push(requestId)
        return { status: 'COMPLETED' }
      },
      result: async (endpoint, { requestId }) => {
        calls.push(requestId)
        return { data: { video: { url: 'https://fal.media/a.mp4' } } }
      },
      cancel: async (endpoint, { requestId }) => calls.push(requestId),
    },
  }
  const job = { kind: 'film', requestId: 'job-3' }
  assert.equal((await runMedia({ ...job, action: 'status' }, client)).url, 'https://fal.media/a.mp4')
  await runMedia({ ...job, action: 'cancel' }, client)
  assert.deepEqual(calls, ['job-3', 'job-3', 'job-3'])
})
test('Ollama uses the local service and only a selected chat model', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).origin, 'http://127.0.0.1:11434')
    requests.push(init.body)
    return Response.json(
      url.endsWith('tags')
        ? { models: [{ name: 'local' }, { name: 'other-cloud' }] }
        : { message: { content: 'A sunset' } },
    )
  })
  assert.deepEqual(await modules.agent.run({}), { models: ['local'] })
  const messages = [{ role: 'user', content: 'Make a prompt' }]
  await assert.rejects(modules.agent.run({ model: 'other-cloud', messages }), /installed/)
  assert.deepEqual(await modules.agent.run({ model: 'local', messages }), { text: 'A sunset' })
  assert.deepEqual(JSON.parse(requests.at(-1)).messages.at(-1), messages[0])
})

test('Wan applies supported output sizes and lengths only', async () => {
  const client = {
    queue: {
      submit: async (_, { input }) => {
        assert.equal(input.resolution, '480p')
        assert.equal(input.num_frames, 129)
        assert.equal(input.frames_per_second, 16)
        return { request_id: 'job' }
      },
    },
  }
  const body = {
    action: 'submit',
    confirmed: true,
    kind: 'film',
    prompt: 'Autumn leaves',
    ratio: '9:16',
    frames: 129,
    resolution: '480p',
  }
  await runMedia(body, client)
  await assert.rejects(
    runMedia({ ...body, kind: 'animate', source: 'data:image/png;base64,YQ==' }, client),
    /resolution/,
  )
  await assert.rejects(runMedia({ ...body, frames: 200 }, client), /frame count/)
})

test('face edits require consent for both original and references, then submit only SDK blobs', async () => {
  const sent = []
  const client = {
    queue: {
      submit: async (_, { input }) => {
        sent.push(input)
        return { request_id: 'sample' }
      },
    },
  }
  const portrait = { target: 'the speaker', image: 'data:image/png;base64,YQ==', rights: true }
  const task = {
    action: 'submit',
    kind: 'recast',
    video: 'data:video/mp4;base64,YQ==',
    prompt: '',
    confirmed: true,
    people: [portrait],
  }
  await assert.rejects(runMedia(task, client), /permission/)
  await assert.rejects(runMedia({ ...task, kind: 'lipsync' }, client), /permission/)
  await assert.rejects(runMedia({ ...task, kind: 'lipsyncPro' }, client), /permission/)
  await assert.rejects(
    runMedia({ ...task, rights: true, people: [{ ...portrait, rights: false }] }, client),
    /permission/,
  )
  await assert.rejects(runMedia({ ...task, rights: true, people: Array(4).fill(portrait) }, client), /three/)
  assert.equal(sent.length, 0)
  await runMedia({ ...task, rights: true }, client)
  assert.equal(sent[0].video_url.type, 'video/mp4')
  assert.equal(sent[0].image_urls[0].type, 'image/png')
  assert.match(sent[0].prompt, /speaker.*@Image1/)
  await runMedia({ ...task, kind: 'lipsync', rights: true, audio: 'data:audio/wav;base64,YQ==' }, client)
  assert.equal(sent[1].audio_url.type, 'audio/wav')
})

test('portrait edits and silent reference shots use the documented SDK input and output types', async () => {
  const data = { action: 'submit', confirmed:true, prompt:'A winter coat', source:'data:image/png;base64,YQ==', ratio:'9:16', duration:8 }
  const calls = []
  const client = { queue: {
    submit: async (id,{input}) => { calls.push({id,input}); return {request_id:'edited'} },
    status: async () => ({status:'COMPLETED'}),
    result: async () => ({data:{images:[{url:'https://fal.media/edited.png'}],video:{url:'https://fal.media/edited.mp4'}}}),
  }}
  for (const kind of ['portrait','cinematic']) {
    await assert.rejects(runMedia({...data,kind},client), /permission/)
    const ticket = await runMedia({...data,kind,rights:true},client)
    const out = await runMedia({...ticket,kind,action:'status'},client)
    assert.equal(out.url, 'https://fal.media/edited.' + (kind === 'portrait' ? 'png' : 'mp4'))
  }
  assert.equal(calls[0].id,'fal-ai/qwen-image-edit-plus')
  assert.deepEqual(calls[0].input.image_urls.map(b=>b.type),['image/png'])
  assert.equal(calls[1].id,'fal-ai/ltx-2.3/image-to-video')
  assert.deepEqual(calls[1].input,{prompt:data.prompt,image_url:calls[1].input.image_url,duration:8,aspect_ratio:'9:16',resolution:'1080p',generate_audio:false})
  assert.equal(calls[1].input.image_url.type,'image/png')
  await assert.rejects(runMedia({...data,kind:'cinematic',rights:true,duration:12},client),/duration/)
  assert.deepEqual(await modules.media.run({action:'availability'},{}),{configured:false})
})

test('a job fal could not finish is reported as failed, while a passing fault stays an error', async () => {
  let status = 422
  const client = { queue: {
    status: async () => ({ status: 'COMPLETED' }),
    result: async () => { throw Object.assign(Error('Unprocessable'), { status }) },
  } }
  const job = { kind: 'film', action: 'status', requestId: 'sample' }
  assert.deepEqual(await runMedia(job, client), { status: 'FAILED' })
  for (status of [401, 404, 429, 500, 503]) await assert.rejects(runMedia(job, client), /Unprocessable/)
})

test('a submission that may have reached fal is never reported as refused', async () => {
  let status
  const client = { queue: { submit: async () => { throw Object.assign(Error('Not sent'), { status }) } } }
  const job = { kind: 'film', action: 'submit', confirmed: true, prompt: 'A bird', ratio: '16:9' }
  for (status of [401, 403, 422, 429]) await assert.rejects(runMedia(job, client), /Not sent/)
  for (status of [undefined, 408, 500, 504]) assert.equal((await runMedia(job, client)).requestId, undefined)
})
