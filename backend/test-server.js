const http = require('http');
const server = http.createServer((req, res) => {
    res.end('Hello');
});
server.listen(3001, () => {
    console.log('pure http server listening on 3001');
});
// Also add a timer to force it to stay alive
setTimeout(() => {
    console.log('10 seconds passed');
}, 10000);
