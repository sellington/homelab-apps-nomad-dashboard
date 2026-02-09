const fastify = require('fastify')({ logger: true });
const path = require('path');
const axios = require('axios');

// Configuration
const NOMAD_URL = process.env.NOMAD_ADDR || 'http://10.1.1.56:4646';

// Register Plugins
fastify.register(require('@fastify/static'), {
    root: path.join(__dirname, 'public'),
    prefix: '/',
});

fastify.register(require('@fastify/websocket'));

// API: Get All Allocations
fastify.get('/api/allocations', async (request, reply) => {
    try {
        const { data } = await axios.get(`${NOMAD_URL}/v1/allocations?filter=ClientStatus%20==%20"running"`);
        // Enrich with Job info if needed, but for now just return the list
        return data.map(alloc => ({
            id: alloc.ID,
            name: alloc.Name,
            job: alloc.JobID,
            status: alloc.ClientStatus,
            node: alloc.NodeID,
            created: alloc.CreateTime
        }));
    } catch (err) {
        reply.code(502).send({ error: 'Failed to fetch allocations from Nomad' });
    }
});

// API: Get Stats for Allocation
fastify.get('/api/allocations/:id/stats', async (request, reply) => {
    const { id } = request.params;
    try {
        const { data } = await axios.get(`${NOMAD_URL}/v1/client/allocation/${id}/stats`);
        return data;
    } catch (err) {
        // 404 is common if stats aren't ready yet or alloc is dead
        reply.code(404).send({ error: 'Stats not available' });
    }
});


// API: Get Allocation Details (Full Info)
fastify.get('/api/allocations/:id', async (request, reply) => {
    const { id } = request.params;
    try {
        const { data } = await axios.get(`${NOMAD_URL}/v1/allocation/${id}`);
        return data;
    } catch (err) {
        reply.code(404).send({ error: 'Allocation not found' });
    }
});

// API: Get Logs (Tail)
fastify.get('/api/allocations/:id/logs', async (request, reply) => {
    const { id } = request.params;
    const { task, type = 'stdout' } = request.query;

    if (!task) {
        return reply.code(400).send({ error: 'Task name required' });
    }

    try {
        // Fetch last 5000 bytes from the end
        const { data } = await axios.get(`${NOMAD_URL}/v1/client/fs/logs/${id}?task=${task}&type=${type}&origin=end&offset=5000&plain=true`);
        return { data };
    } catch (err) {
        // console.error(`Log fetch failed for ${id}:`, err.message);
        reply.send({ data: '> Unable to fetch logs (Container may be starting or log file empty)' });
    }
});

// WebSocket: Stream Logs (To be implemented)
fastify.register(async function (fastify) {
    fastify.get('/ws/logs/:id', { websocket: true }, (connection /* SocketStream */, req /* FastifyRequest */) => {
        connection.socket.on('message', message => {
            // Handle incoming messages
            connection.socket.send('Log streaming not initialized yet');
        });
    });
});

// Start Server
const start = async () => {
    try {
        await fastify.listen({ port: 3000, host: '0.0.0.0' });
    } catch (err) {
        fastify.log.error(err);
        process.exit(1);
    }
};
start();
