console.log(require.resolve('supertest'));
const request = require('supertest');
const app = require('../server');

describe('GET /', () => {
  it('should respond with a 200 status code', async () => {
    const response = await request(app).get('/');
    expect(response.statusCode).toBe(200);
  });
});

describe('GET /genres', () => {
  it('should respond with a 200 status code', async () => {
    const response = await request(app).get('/genres');
    expect(response.statusCode).toBe(200);
  });
});

describe('GET /admin/fetch', () => {
  it('should respond with a 200 status code', async () => {
    const response = await request(app).get('/admin/fetch');
    expect(response.statusCode).toBe(200);
  });
});
