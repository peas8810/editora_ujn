import { loadBooks, el, externalLink, bookCover } from "../acervo.js";
import { authorLinks, references, sharePanel, relatedBooks } from "../experiencia.js?v=1";
import { normalizedIsbn } from "../isbn.js";

const { text, setText } = window.editorialLanguage;
const article = document.getElementById("obra");
const status = document.getElementById("estado");

function showBook(book, books) {
  const info = el("div", "", "obra-info");
  const title = el("h1", book.title);
  title.id = "titulo-obra";
  info.append(el("p", book.category || "Editora UJN", "tag"), title);
  if (book.authors) info.append(authorLinks(book));

  const actions = el("div", "", "obra-acoes");
  const pdf = externalLink(text("PDF original ↗"), book.documentUrl, "outline");
  const reader = el("a", text("Ler no UJN Reader"), "primary");
  reader.href = "../reader/?isbn=" + encodeURIComponent(book.isbn);
  const registry = externalLink(text("Consultar ISBN na CBL ↗"), "https://www.cblservicos.org.br/isbn/pesquisa/", "outline");
  for (const link of [reader, pdf, registry]) {
    if (link) actions.append(link);
  }
  info.append(actions);
  const trust = el("section", "", "isbn-trust");
  const copy = el("div");
  copy.append(el("p", text("Transparência editorial"), "eyebrow"), el("h2", text("Consulte o ISBN na fonte oficial")), el("p", text("Confira os dados bibliográficos das publicações na Agência Brasileira do ISBN, da Câmara Brasileira do Livro (CBL).")));
  const lookup = externalLink(text("Consultar ISBN na CBL ↗"), "https://www.cblservicos.org.br/isbn/pesquisa/", "outline");
  trust.append(copy, lookup);
  info.append(trust);

  const details = el("dl");
  function addRow(label, value, links = []) {
    if (!value && !links.length) return;
    const definition = el("dd", value);
    for (const link of links) definition.append(link);
    details.append(el("dt", label), definition);
  }
  const isbnCode = String(book.isbn || "").trim();
  const isbnSearch = (() => {
    try {
      const u = new URL(book.isbnUrl);
      if (u.origin === "https://www.cblservicos.org.br" && u.pathname === "/isbn/pesquisa/" && u.searchParams.get("q")?.trim().replace(/-/g,"") === isbnCode) return u.href;
    } catch {}
    if (!/^\d{13}$/.test(isbnCode)) return null;
    return "https://www.cblservicos.org.br/isbn/pesquisa/?page=1&q=%20" + isbnCode + "%20&filtrar_por%5B0%5D=isbn&ord%5B0%5D=relevancia&dir%5B0%5D=asc";
  })();
  const isbnLink = externalLink(text("Consulta ISBN"), isbnSearch, "isbn-record-link");
  if (isbnLink) {
    isbnLink.style.marginInlineStart = "12px";
    isbnLink.style.display = "inline-block";
    isbnLink.style.textDecoration = "underline";
    addRow("ISBN", isbnCode, [isbnLink]);
  } else {
    addRow("ISBN", isbnCode);
  }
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
  info.append(references(book), sharePanel(book));
  const related = relatedBooks(book, books); if (related) info.append(related);
  const invite = el("section", "", "premium-panel premium-invite");
  invite.append(el("h2", text("Seu conhecimento merece uma obra.")));
  const publish = el("a", text("Quero publicar meu livro"), "primary"); publish.href = "../publicar/"; invite.append(publish); info.append(invite);
  const cover = bookCover(book);
  const visual = el("div", "", "obra-visual");
  visual.append(cover);
  if (/Livro digital/i.test(book.format || "")) {
    const seal = el("img", "", "obra-ebook-seal");
    seal.src = "../reader/ebook-selo-2026.webp";
    seal.alt = "E-book Editora UJN 2026 — acesso livre on-line, impressão proibida";
    visual.append(seal);
  }
  article.replaceChildren(visual, info);
  article.hidden = false;
  status.hidden = true;
}

const isbn = normalizedIsbn(new URLSearchParams(location.search).get("isbn"));
try {
  const books = await loadBooks();
  const book = isbn ? books.find((item) => item.isbn === isbn) : null;
  if (book) {
    document.title = `${book.title} | Editora UJN`;
    const canonical = el("link");
    canonical.rel = "canonical";
    canonical.href = `https://publisherujn.com/editora/livro/?isbn=${book.isbn}`;
    document.head.append(canonical);
    showBook(book, books);
    document.addEventListener("editorial-language-change", () => showBook(book, books));

  } else {
    setText(status, "Obra não encontrada no catálogo.");
  }
} catch {
  setText(status, "Catálogo temporariamente indisponível. Atualize a página para tentar novamente.");
}
