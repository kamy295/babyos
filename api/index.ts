import app from "../server/src/app";

export default {
  async fetch(request: Request): Promise<Response> {
    return await app.fetch(request);
  },
};
