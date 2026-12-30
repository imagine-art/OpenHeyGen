// The web client never supplies an executable, repository, URL or destination.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { access, link, mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'

const windows = process.platform === 'win32'
export function modulePaths(id, env) {
  const dir = join(resolve(env.OPENHEYGEN_MODULES || join(homedir(), '.openheygen', 'modules')), id)
  const python = join(dir, '.venv', windows ? 'Scripts/python.exe' : 'bin/python')
  return {dir, python}
}

function environment(env, {dir, python}, installing) {
  const pass = ['PATH','HOME','USERPROFILE','SystemRoot','SYSTEMROOT','TEMP','TMP','TMPDIR','LANG',
    'CUDA_HOME','CUDA_PATH','LD_LIBRARY_PATH','SSL_CERT_FILE','SSL_CERT_DIR','REQUESTS_CA_BUNDLE']
  return {
    ...Object.fromEntries(pass.filter(key => env[key]).map(key => [key, env[key]])),
    PATH: dirname(python) + delimiter + (env.PATH || ''),
    VIRTUAL_ENV: join(dir,'.venv'), HF_HOME: join(dir,'hf'), TORCH_HOME: join(dir,'torch'),
    PYTHONNOUSERSITE:'1', PYTHONUNBUFFERED:'1', PYTHONUTF8:'1', HF_HUB_DISABLE_TELEMETRY:'1',
    HF_HUB_DISABLE_IMPLICIT_TOKEN:'1', DO_NOT_TRACK:'1', WANDB_DISABLED:'true',
    GIT_TERMINAL_PROMPT:'0', PIP_DISABLE_PIP_VERSION_CHECK:'1', PIP_NO_INPUT:'1',
    ...(!installing && {HF_HUB_OFFLINE:'1', TRANSFORMERS_OFFLINE:'1'}),
  }
}

function runProcess(command, args, {cwd, env, signal, onLine, failure}) {
  signal.throwIfAborted()
  return new Promise((accept, reject) => {
    const child = spawn(command, args, {cwd, env, windowsHide:true, detached:!windows, stdio:['ignore','pipe','pipe']})
    let issue, timer
    const stop = () => {
      if (!child.pid) return
      if (windows) {
        const killer = spawn('taskkill.exe',['/pid',String(child.pid),'/t','/f'],{stdio:'ignore',windowsHide:true})
        killer.on('error', () => child.kill())
      } else {
        // Each invocation has its own process group, including pip, FFmpeg and Python workers.
        const kill = name => { try { process.kill(-child.pid, name) } catch { /* already exited */ } }
        kill('SIGTERM')
        timer = setTimeout(() => kill('SIGKILL'), 4000)
      }
    }
    signal.addEventListener('abort', stop, {once:true})
    const read = line => {
      if (issue || signal.aborted) return
      try { onLine?.(line) } catch (error) { issue = error; stop() }
    }
    for (const input of [child.stdout, child.stderr]) createInterface({input}).on('line', read)
    child.once('error', error => {
      issue = Error(error.code === 'ENOENT' ? 'Could not find ' + (isAbsolute(command) ? 'the installed program' : command) +
        '. Install it and restart the runner.' : 'The computer could not start this step. Check the setup and try again.')
    })
    child.once('close', code => {
      clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      if (signal.aborted) reject(signal.reason)
      else if (issue) reject(issue)
      else if (code !== 0) reject(Object.assign(Error(failure),{code}))
      else accept()
    })
  })
}

function inside(dir, file) {
  const path = relative(dir, file)
  return path && !isAbsolute(path) && !path.startsWith('..')
}

async function verified(file, sha, signal) {
  const digest = createHash('sha256')
  try {
    for await (const part of createReadStream(file,{signal})) digest.update(part)
    return digest.digest('hex') === sha
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return false
  }
}

async function downloadFile(dir, url, file, sha, signal, progress) {
  if (!inside(dir,file) || !/^https:\/\//.test(url) || !/^[0-9a-f]{64}$/.test(sha))
    throw Error('The model download is missing its address or verification code. Update the runner.')
  await mkdir(dirname(file), {recursive:true})
  // Two tools can depend on the same immutable weights. Link by verified content,
  // without granting either project access to the other's working directory.
  const cache = join(dirname(dir),'.weights',sha)
  await mkdir(dirname(cache),{recursive:true,mode:0o700})
  if (await verified(file,sha,signal)) {
    await link(file,cache).catch(()=>{})
    return file
  }
  if (await verified(cache,sha,signal)) {
    await rm(file,{force:true})
    if (await link(cache,file).then(()=>true,()=>false)) return file
  } else await rm(cache,{force:true})
  const part = file + '.partial'
  try {
    const response = await fetch(url,{signal, headers:{'accept-encoding':'identity'}})
    if (!response.ok || !response.body || !response.url.startsWith('https://'))
      throw Error('The model download was interrupted. Check the connection and retry setup.')
    const hash = createHash('sha256')
    let size = 0, last = 0
    const total = Number(response.headers.get('content-length'))
    await pipeline(response.body, async function* (stream) {
      for await (const chunk of stream) {
        hash.update(chunk)
        size += chunk.length
        if (Date.now() - last >= 500) {
          progress('Downloading model file · ' + Math.ceil(size/1048576) +
            (total > 0 ? ' of ' + Math.ceil(total/1048576) : '') + ' MB')
          last = Date.now()
        }
        yield chunk
      }
    }, createWriteStream(part,{mode:0o600}), {signal})
    if (hash.digest('hex') !== sha) throw Error('The download failed verification. Retry setup to get a fresh copy.')
    signal.throwIfAborted()
    await rename(part,file)
    await link(file,cache).catch(()=>{})
    return file
  } finally { await rm(part,{force:true}) }
}

export function createContext(id, sourceEnv, job, progress) {
  const paths = modulePaths(id,sourceEnv)
  const {dir,python} = paths
  const {work,files,controller,installing} = job
  const {signal} = controller
  const env = environment(sourceEnv, paths, installing)
  const exec = (cmd,args,options={}) => runProcess(cmd,args,{
    cwd: options.cwd || dir, env:{...env,...options.env}, signal, onLine:options.onLine,
    failure: installing ? 'Setup failed. Check disk space, network access and the listed requirements, then try again.'
      : 'Processing stopped. Check the input files and available memory, then try again.',
  })
  const ctx = {...paths,work,files,signal,env,progress,exec}
  if (installing) Object.assign(ctx,{
    download: (url,file,sha) => downloadFile(dir,url,file,sha,signal,progress),
    pip: (...args) => exec(python,['-m','pip','install',...args],{
      onLine: line => {
        if (line.startsWith('Collecting ')) progress('Preparing required packages')
        if (line.startsWith('Installing collected packages')) progress('Installing required packages')
      }
    }),
    async checkout(repo, ref, folder, manifest) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[a-f0-9]{40}$/.test(ref) || !/^[\w-][\w.-]*$/.test(folder))
        throw Error('The source revision is missing. Update the runner.')
      const selected = manifest && (await readFile(manifest, 'utf8')).trim().split(/\r?\n/)
      if (selected?.some(file => file.split('/').some(part => !/^[\w-][\w.-]*$/.test(part))))
        throw Error('The list of source files is invalid. Update the runner.')
      const target = join(dir,folder)
      const temporary = await mkdtemp(join(dir,'.checkout-'))
      progress('Getting ' + repo.split('/')[1] + ' from GitHub')
      try {
        const git = (...args) => exec('git',args,{cwd:temporary, env:{GIT_LFS_SKIP_SMUDGE:'1'}})
        await git('init','--quiet')
        await git('remote','add','origin','https://github.com/'+repo+'.git')
        if (selected) {
          // Fetch only the tree, then the exact files used by this runner in one request.
          // Without that request checkout gets each file on its own. The file cache in Git
          // for Windows can hide files that arrive during a command, which made setup fail there.
          await git('config','remote.origin.promisor','true')
          await git('config','core.fscache','false')
          await git('fetch','--quiet','--depth=1','--no-tags','--filter=blob:none','origin',ref)
          const blobs = new Set()
          await exec('git',['ls-tree','-r',ref,'--',...selected],{cwd:temporary, onLine(line) {
            const id = /^\d+ blob ([a-f0-9]{40})\t/.exec(line)?.[1]
            if (id) blobs.add(id)
          }})
          if (blobs.size) await git('-c','fetch.negotiationAlgorithm=noop','fetch','--quiet','--no-tags','--filter=blob:none','origin',...blobs)
          await git('-c','core.autocrlf=false','checkout','--quiet',ref,'--',...selected)
        } else {
          await git('fetch','--quiet','--depth=1','--no-tags','origin',ref)
          await git('checkout','--quiet','--detach',ref)
        }
        await rm(join(temporary,'.git'),{recursive:true,force:true})
        signal.throwIfAborted()
        // Only replace this module's private checkout. Its downloads live outside the checkout.
        await rm(target,{force:true,recursive:true})
        await rename(temporary,target)
      } finally { await rm(temporary,{force:true,recursive:true}) }
      return target
    },
  })
  return ctx
}

export async function prepareEnvironment(ctx, version='3.11') {
  ctx.progress('Preparing an isolated Python installation')
  await mkdir(ctx.dir,{recursive:true,mode:0o700})
  const venv = join(ctx.dir,'.venv')
  const command = windows ? 'py' : 'python'+version
  const options = windows ? ['-'+version] : []
  // Do not use the venv's own Python to recreate it after an interrupted installation.
  const env = {...ctx.env, PATH:ctx.env.PATH.split(delimiter).slice(1).join(delimiter)}
  delete env.VIRTUAL_ENV
  await runProcess(command,[...options,'-m','venv',venv],{
    env, cwd:ctx.dir, signal:ctx.signal, failure:'Install Python '+version+' with venv support and retry setup.',
  })
  await access(ctx.python)
}
