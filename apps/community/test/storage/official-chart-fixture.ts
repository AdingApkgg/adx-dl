/** Use a real catalog slot without embedding a second copy of its notation in the tests. */
export async function officialChartFixture() {
  const source = await Bun.file(new URL("../../../web/public/adxcs/12069/maidata.txt", import.meta.url)).text();
  const slot = /^&inote_4=([\s\S]*?)(?=^&|$(?![\s\S]))/m.exec(source);
  if (!slot?.[1]?.trim()) throw new Error("Official chart fixture is missing difficulty 4");
  return new TextEncoder().encode(`&title=Retitled fixture\n&inote_4=${slot[1]}`);
}
