/**
 * Focused local-file preparation regressions. Uses in-memory File doubles and
 * real Blob/ArrayBuffer bytes; no account, Storage request or malware scan.
 * Run from the updated repository: node qa/test-replacement-file-read.mjs
 */
import assert from 'node:assert/strict';
import {
  prepareReplacementFile,
  validateReplacementFile,
  replacementErrorMessage,
  ReplacementFileReadError
} from '../assets/file-replacement.js';

const MAX=25*1024*1024;
const ZIP=Uint8Array.from([80,75,3,4,9,8,7,6]);
let passed=0;

function fileDouble({name='example.jar',size=ZIP.byteLength,bytes=ZIP,type='',readError}={}) {
  const calls={read:0,slice:0};
  const file={name,size,type,async arrayBuffer(){
    calls.read++;
    if(readError)throw readError;
    return bytes.slice().buffer;
  },slice(){calls.slice++;throw new Error('The original disk File must not be sliced or read again.');}};
  return {file,calls};
}

async function test(name,action) {
  try {await action();passed++;console.log('PASS '+name);}
  catch(error){console.error('FAIL '+name);throw error;}
}

await test('one original read validates and prepares the exact uploaded bytes',async()=>{
  const {file,calls}=fileDouble({name:'My Mod.JAR',type:'application/octet-stream'});
  const prepared=await prepareReplacementFile(file);
  assert.equal(calls.read,1);
  assert.equal(calls.slice,0);
  assert.equal(prepared.name,'My Mod.JAR');
  assert.equal(prepared.size,ZIP.byteLength);
  assert.equal(prepared.mime,'application/java-archive');
  assert.ok(prepared.body instanceof Blob);
  assert.equal(prepared.body.type,prepared.mime);
  assert.equal(prepared.body.size,prepared.size);
  assert.deepEqual(new Uint8Array(await prepared.body.arrayBuffer()),ZIP);
  assert.equal(calls.read,1,'Reading the upload body must not reread the selected source');
});

await test('ZIP packages use normalized ZIP MIME while preserving their filename',async()=>{
  const {file}=fileDouble({name:'A Release.ZIP',type:'text/plain'});
  const prepared=await prepareReplacementFile(file);
  assert.equal(prepared.name,'A Release.ZIP');
  assert.equal(prepared.mime,'application/zip');
  assert.equal(prepared.body.type,'application/zip');
});

await test('existing PK0506 empty-ZIP signature remains accepted',async()=>{
  const bytes=Uint8Array.from([80,75,5,6,0,0,0,0]);
  const {file}=fileDouble({name:'empty-archive.zip',bytes});
  assert.deepEqual(new Uint8Array(await (await prepareReplacementFile(file)).body.arrayBuffer()),bytes);
});

await test('validation compatibility export still returns the normalized MIME',async()=>{
  const {file,calls}=fileDouble();
  assert.equal(await validateReplacementFile(file),'application/java-archive');
  assert.equal(calls.read,1);
  assert.equal(calls.slice,0);
});

await test('a source that disappears after preparation cannot invalidate the upload body',async()=>{
  let deleted=false;
  let reads=0;
  const file={name:'disappearing.jar',size:ZIP.byteLength,
    async arrayBuffer(){reads++;if(deleted)throw new DOMException('Missing source','NotFoundError');return ZIP.slice().buffer;},
    slice(){throw new Error('Do not retain the disk-backed File');}};
  const prepared=await prepareReplacementFile(file);
  deleted=true;
  assert.deepEqual(new Uint8Array(await prepared.body.arrayBuffer()),ZIP);
  assert.equal(reads,1);
});

await test('changing source bytes and metadata later cannot change the validated snapshot',async()=>{
  const source=ZIP.slice();
  const file={name:'original.jar',size:source.byteLength,arrayBuffer:async()=>source.buffer};
  const prepared=await prepareReplacementFile(file);
  source.fill(0);file.name='changed.jar';file.size=0;
  assert.equal(prepared.name,'original.jar');
  assert.equal(prepared.size,ZIP.byteLength);
  assert.deepEqual(new Uint8Array(await prepared.body.arrayBuffer()),ZIP);
});

for(const name of ['NotFoundError','NotReadableError','SecurityError','AbortError']) {
  await test(name+' at the local read boundary gives choose-again guidance without retrying',async()=>{
    const cause=new DOMException('A requested file or directory could not be found at the time an operation was processed.',name);
    const {file,calls}=fileDouble({readError:cause});
    await assert.rejects(()=>prepareReplacementFile(file),error=>{
      assert.ok(error instanceof ReplacementFileReadError);
      assert.equal(error.name,'ReplacementFileReadError');
      assert.equal(error.code,'CLAUDRINTH_LOCAL_FILE_READ');
      assert.equal(error.cause,cause);
      assert.match(replacementErrorMessage(error),/could not be read from your device/);
      assert.match(replacementErrorMessage(error),/choose the file again/);
      assert.match(replacementErrorMessage(error),/current mod file and virus-check badge are unchanged/);
      return true;
    });
    assert.equal(calls.read,1);
    assert.equal(calls.slice,0);
  });
}

for(const size of [ZIP.byteLength-1,ZIP.byteLength+1]) {
  await test('a full read with '+size+' declared bytes must match exactly',async()=>{
    const {file,calls}=fileDouble({size});
    await assert.rejects(()=>prepareReplacementFile(file),ReplacementFileReadError);
    assert.equal(calls.read,1);
  });
}

await test('an invalid full-read return value cannot become an upload body',async()=>{
  const file={name:'invalid-return.jar',size:ZIP.byteLength,arrayBuffer:async()=>ZIP};
  await assert.rejects(()=>prepareReplacementFile(file),ReplacementFileReadError);
});

await test('the exact 25 MiB limit can be fully read and prepared',async()=>{
  const bytes=new Uint8Array(MAX);bytes.set(ZIP);
  const {file,calls}=fileDouble({name:'maximum.jar',size:MAX,bytes});
  const prepared=await prepareReplacementFile(file);
  assert.equal(prepared.body.size,MAX);
  assert.equal(prepared.size,MAX);
  assert.equal(calls.read,1);
});

await test('oversized and empty files are rejected before touching disk',async()=>{
  for(const size of [0,MAX+1,-1,NaN,Infinity,1.5]) {
    const {file,calls}=fileDouble({size});
    await assert.rejects(()=>prepareReplacementFile(file),/larger than zero bytes.*25 MiB/);
    assert.equal(calls.read,0);
    assert.equal(calls.slice,0);
  }
});

await test('unsafe or missing filenames are rejected before reading',async()=>{
  for(const name of ['', 'a'.repeat(181), 'folder/mod.jar','folder\\mod.jar','a..jar','control\u0000.jar']) {
    const {file,calls}=fileDouble({name});
    await assert.rejects(()=>prepareReplacementFile(file),/simple filename/);
    assert.equal(calls.read,0);
  }
  await assert.rejects(()=>prepareReplacementFile(null),/simple filename/);
});

await test('unsupported extensions are rejected before reading',async()=>{
  for(const name of ['file.exe','file','file.jar.html']) {
    const {file,calls}=fileDouble({name});
    await assert.rejects(()=>prepareReplacementFile(file),/Choose a \.jar or \.zip/);
    assert.equal(calls.read,0);
  }
});

await test('invalid archive contents are rejected from the snapshot bytes',async()=>{
  const bytes=Uint8Array.from([0,0,0,0,9,8,7,6]);
  const {file,calls}=fileDouble({bytes});
  await assert.rejects(()=>prepareReplacementFile(file),error=>{
    assert.equal(error instanceof ReplacementFileReadError,false);
    assert.match(error.message,/does not look like a JAR or ZIP archive/);
    return true;
  });
  assert.equal(calls.read,1);
});

await test('a short but completely read file fails archive validation',async()=>{
  const bytes=Uint8Array.from([80,75,3]);
  const {file}=fileDouble({bytes,size:3});
  await assert.rejects(()=>prepareReplacementFile(file),/does not look like a JAR or ZIP archive/);
});

await test('missing bucket and object service errors are not labelled local-file failures',async()=>{
  const cases=[
    {name:'StorageApiError',status:404,code:'NoSuchBucket',message:'Bucket not found'},
    {name:'StorageApiError',status:404,code:'NoSuchKey',message:'Object not found'},
    {name:'StorageApiError',status:404,code:'NotFound',message:'The resource was not found'}
  ];
  for(const error of cases)assert.equal(replacementErrorMessage(error),error.message);
});

await test('the exact browser wording outside the read boundary is not guessed to be local',async()=>{
  const message='A requested file or directory could not be found at the time an operation was processed.';
  assert.equal(replacementErrorMessage({name:'StorageUnknownError',message}),message);
});

await test('existing migration, session and permission guidance is preserved',async()=>{
  assert.match(replacementErrorMessage({code:'PGRST202',message:'Could not find the function'}),/007_replace_mod_file/);
  assert.match(replacementErrorMessage({code:'42501',message:'Permission denied'}),/mod owner or a site administrator/);
  assert.match(replacementErrorMessage({message:'JWT token expired'}),/session expired/);
});

console.log(`All ${passed} replacement file-read checks passed. No live service calls were made.`);
