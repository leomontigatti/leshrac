import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** A made-up shop on "WordPress", or the same shop moved with one mistake. */
export type Mistake = "phone" | "title" | "lost click id" | "missing file" | "REF made once" | "colour";
export const phone = "5491100000000";

const page = (name: string, mistake?: Mistake) => `<!doctype html><html lang="es"><head><meta charset="utf-8">
<title>${name}${mistake === "title" ? "!" : ""} | Taller Ejemplo</title><meta name="description" content="${name} del taller">
<link rel="canonical" href="https://taller.example/"></head>
<body><main><section style="background:${mistake === "colour" ? "#fcc" : "#eee"};height:200px"><h1>${name}</h1><p>Llame al 11 0000-0000</p>
<div class="sel"><select name="marca"><option value="">-</option><option value="a">Marca A</option></select>
<select name="modelo"><option value="m">Modelo M</option></select><select name="anio"><option value="2020">2020</option></select></div>
<a data-origen="hero" href="https://api.whatsapp.com/send?phone=${mistake === "phone" ? "5491100000001" : phone}&text=Hola">WhatsApp</a><a href="/">Inicio</a></section></main>
<script>
window.dataLayer=[];
var ref=(document.cookie.match(/ref=(\\w+)/)||[])[1]||${mistake === "REF made once" ? '"AAAAA"' : 'Math.random().toString(36).slice(2,7).toUpperCase().padEnd(5,"X")'};
document.cookie="ref="+ref;dataLayer.push({event:"session_init",ref:ref});
document.querySelector("[name=anio]").addEventListener("change",function(){dataLayer.push({event:"vehicle_select",anio:this.value})});
document.querySelector("a[data-origen]").addEventListener("click",function(){dataLayer.push({event:"whatsapp_click",ref:ref});navigator.sendBeacon("/ref",JSON.stringify({ref:ref}))});
</script></body></html>`;

export async function open(mistake?: Mistake) {
  const server = createServer((request, response) => {
    const { origin, pathname, search } = new URL(request.url!, `http://${request.headers.host}`);
    const send = (type: string, body: string, status = 200) => response.writeHead(status, { "content-type": type }).end(body);
    if (pathname === "/" || pathname === "/taller/") return send("text/html", page(pathname === "/" ? "Inicio" : "Taller", mistake));
    if (pathname === "/viejo") return response.writeHead(301, { location: `/taller/${mistake === "lost click id" ? "" : search}` }).end();
    if (pathname === "/sitemap.xml") return send("text/xml", `<urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/taller/</loc></url></urlset>`);
    if (pathname === "/robots.txt") return send("text/plain", "User-agent: *\nAllow: /");
    if (pathname === "/wp-content/uploads/a.png" && mistake !== "missing file") return send("image/png", "");
    if (pathname === "/a/") return response.writeHead(301, { location: "/wp-content/uploads/a.png" }).end();
    if (pathname === "/wp-json/wp/v2/pages") return send("application/json", JSON.stringify([{ link: `${origin}/` }]));
    if (pathname === "/wp-json/wp/v2/media")
      return send("application/json", JSON.stringify([{ source_url: `${origin}/wp-content/uploads/a.png`, link: `${origin}/a/`, mime_type: "image/png", alt_text: "" }]));
    send("text/plain", "", 404);
  });
  await new Promise<void>((done) => server.listen(0, done));
  return { origin: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

export const settings = (origin: string) => ({
  origin, phones: ["SHOP_PHONE"], content: ["main"], probeQuery: "gclid=TEST", redirects: ["/viejo"], legacy: [],
  behaviour: {
    whatsapp: "a[href*='api.whatsapp']", selector: ".sel", fields: { brand: "[name=marca]", model: "[name=modelo]", year: "[name=anio]" },
    events: ["session_init", "vehicle_select", "whatsapp_click"], refCookie: "ref",
  },
  look: { sections: "main section", limit: { pixels: 2, height: 4 } },
});
