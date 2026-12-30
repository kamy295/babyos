import app from "../server/src/app.js";

export default {
  async fetch(request: Request): Promise<Response> {
    return await app.fetch(request);
  },
};
