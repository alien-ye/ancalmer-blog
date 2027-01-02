export function GET() {
  const rows = [
    "输入目标,位置百分比,重复序号,实际输入词元,实际输出词元,首字毫秒,总耗时毫秒,每词元毫秒,KV实测MiB,是否答对,缓存命中,模型版本,备注",
  ];
  for (const size of [512, 2048, 8192])
    for (const position of [10, 50, 90])
      for (let i = 1; i <= 5; i++)
        rows.push([size, position, i, ...Array(10).fill("")].join(","));
  return new Response("\uFEFF" + rows.join("\r\n"), {
    headers: { "Content-Type": "text/csv;charset=utf-8" },
  });
}
