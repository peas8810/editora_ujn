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
  const doiRecord = (book.records || []).find(r => /^DOI$/i.test((r.label || "").trim()) && r.code);
  const doi = String(book.doi || doiRecord?.code || "").trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  if (/^10\.\d{4,9}\/\S+$/i.test(doi)) {
    const link = externalLink(doi, "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/"));
    if (link) addRow("DOI", "", [link]);
  }
  addRow(text("Edição"), book.edition);
  addRow(text("Formato"), book.format);
  addRow(text("Ano"), book.year);
  addRow(text("Páginas"), book.pages);
  for (const record of (book.records || [])) {
    if (/^DOI$/i.test((record.label || "").trim())) continue;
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

  } else {
    setText(status, "Obra não encontrada no catálogo.");
  }
} catch {
  setText(status, "Catálogo temporariamente indisponível. Atualize a página para tentar novamente.");
}
