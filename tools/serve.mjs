// Serves this folder to the browser:   node tools/serve.mjs [port]
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname, extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp'};

export async function serve(port=0)
{
    const server = createServer(async (request, response)=>
    {
        const path = join(root, decodeURIComponent(new URL(request.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
        try
        {
            if (!path.startsWith(root + sep)) throw 0;
            const body = await readFile(path);
            response.writeHead(200, {'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store'});
            response.end(body);
        }
        catch { response.writeHead(404).end(); }
    });
    await new Promise((done, fail)=> server.on('error', fail).listen(port, '127.0.0.1', done));
    return server;
}

if (process.argv[1] && resolve(process.argv[1]) == fileURLToPath(import.meta.url))
{
    const server = await serve(parseInt(process.argv[2]) || 8126);
    console.log(`Austin Bat City: http://localhost:${server.address().port}`);
}
