export const loader = async () => {
  return Response.json(
    {
      ok: true,
      service: "configure3d",
      version: "1.1.0",
      timestamp: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
};
