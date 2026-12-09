import { loadBooks, el, externalLink, bookCover } from "../acervo.js";
import { normalizedIsbn } from "../isbn.js";

const { text, setText } = window.editorialLanguage;
const article = document.getElementById("obra");
const status = document.getElementById("estado");

function showBook(book) {
  const info = el("div", "", "obra-info");
  const title = el("h1", book.title);
  title.id = "titulo-obra";
  info.append(el("p", book.category || "Editora UJN", "tag"), title);
  if (book.authors) info.append(el("p", book.authors, "muted"));

  const actions = el("div", "", "obra-acoes");
  const pdf = externalLink(text("Ler livro ↗"), book.documentUrl, "primary");
  const registry = externalLink(text("Consultar registro ↗"), book.isbnUrl, "outline");
  for (const link of [pdf, registry]) {
    if (link) actions.append(link);
  }
  info.append(actions);

  const details = el("dl");
  function addRow(label, value, links = []) {
    if (!value && !links.length) return;
    const definition = el("dd", value);
    for (const link of links) definition.append(link);
    details.append(el("dt", label), definition);
  }
  addRow("ISBN", book.isbn);
  addRow(text("Edição"), book.edition);
  addRow(text("Formato"), book.format);
  addRow(text("Ano"), book.year);
  addRow(text("Páginas"), book.pages);
  for (const record of book.records) {
    const recordLink = externalLink(text("Consultar ↗"), record.url);
    const fileLink = externalLink(text("Documento ↗"), record.documentUrl);
    addRow(record.label, record.code, [recordLink, fileLink].filter(Boolean));
  }
  info.append(details);
  if (book.description) {
    info.append(el("h2", text("Sinopse")), el("p", book.description, "detail-copy"));
  }
  article.replaceChildren(bookCover(book), info);
  article.hidden = false;
  status.hidden = true;
}

const isbn = normalizedIsbn(new URLSearchParams(location.search).get("isbn"));
try {
  const book = isbn ? (await loadBooks()).find((item) => item.isbn === isbn) : null;
  if (book) {
    document.title = `${book.title} | Editora UJN`;
    const canonical = el("link");
    canonical.rel = "canonical";
    canonical.href = `https://publisherujn.com/editora/livro/?isbn=${book.isbn}`;
    document.head.append(canonical);
    showBook(book);
    document.addEventListener("editorial-language-change", () => showBook(book));
    // The catalog sheet remains the primary source. Only confirmed production DOIs
    // from the separate Crossref ledger are shown; outages never hide the book.
    if (!book.records.some(r => /\bdoi\b/i.test(r.label || "") && !/cap[ií]tulo/i.test(r.label || ""))) {
      void (async () => {
        try {
          const url = new URL("https://jufnkfyvqgkrxsbctqqk.supabase.co/functions/v1/ujn-editora-book-doi");
          url.searchParams.set("isbn", book.isbn);
          const response = await fetch(url, { credentials:"omit", referrerPolicy:"no-referrer", signal:AbortSignal.timeout(6000) });
          if (!response.ok) return;
          const {doi} = await response.json();
          if (typeof doi !== "string" || !/^10\.61164\/ujn\.b\.[a-f0-9]{24}$/.test(doi)) return;
          book.records.push({label:"DOI",code:doi,url:"https://doi.org/"+doi,documentUrl:""});
          showBook(book);
        } catch { /* The existing catalog remains available. */ }
      })();
    }

  } else {
    setText(status, "Obra não encontrada no catálogo.");
  }
} catch {
  setText(status, "Catálogo temporariamente indisponível. Atualize a página para tentar novamente.");
}
