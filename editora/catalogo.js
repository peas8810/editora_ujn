import { loadBooks, el, bookCover } from "./acervo.js";
import { authorLinks, authorNames, authorKey, miniBook } from "./experiencia.js?v=1";
import { normalizedIsbn } from "./isbn.js";

const { text, setText } = window.editorialLanguage;
const byId = (id) => document.getElementById(id);
const list = byId("books");
const search = byId("query");
const category = byId("category");
const area = document.querySelector("[data-catalog-area]")?.dataset.catalogArea;
const normalize = (value) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");
const categoryKey = (value) => normalize(value).replace(/[^a-z0-9]+/g, " ").trim();
const areaKey = area && categoryKey(area);
let books = [];

function showState(title, copy) {
  byId("state").hidden = !title;
  setText(byId("state-title"), title);
  setText(byId("state-copy"), copy);
}

function bookCard(book) {
  const card = el("article", "", "card");
  const body = el("div", "", "card-body");
  body.append(
    el("p", [book.category, book.year].filter(Boolean).join(" · "), "tag"),
    el("h3", book.title),
    authorLinks(book)
  );
  const link = el("a", text("Ver livro →"), "card-link");
  const bookUrl = new URL("./livro/", import.meta.url);
  bookUrl.searchParams.set("isbn", book.isbn);
  link.href = bookUrl.href;
  link.setAttribute("aria-label", text("Ver livro {title}", { title: book.title }));
  card.append(bookCover(book), body);
  if (book.isbn) {
    const isbn = el("p", "", "card-isbn");
    isbn.append(el("strong", "ISBN"), document.createTextNode(" " + book.isbn));
    card.append(isbn);
  }
  card.append(link);
  return card;
}

function render() {
  const term = normalize(search.value.trim());
  const isbn = normalizedIsbn(term) || term.replace(/[\s-]/g, "");
  const isIsbnSearch = /^\d+[\dx]?$/.test(isbn);
  const filtered = books.filter((book) => {
    const text = [book.title, book.authors, book.isbn, ...book.records.map((record) => record.code)].join(" ");
    return (!category.value || book.category === category.value)
      && (normalize(text).includes(term) || (isIsbnSearch && book.isbn.includes(isbn)));
  });
  list.replaceChildren(...filtered.map(bookCard));
  byId("count").hidden = false;
  setText(byId("count"), filtered.length === 1 ? "1 obra" : "{count} obras", { count: filtered.length });
  showState(filtered.length ? "" : "Nenhuma obra encontrada", "Tente buscar outro título, autor ou código.");
}

search?.addEventListener("input", render);
category?.addEventListener("change", render);

function renderArea() {
  list.replaceChildren(...books.map(bookCard));
  showState(
    books.length ? "" : "Nenhuma obra publicada nesta área",
    "As obras desta área serão apresentadas aqui após a publicação."
  );
}

try {
  books = await loadBooks();
  const authors = byId("featured-authors");
  if (authors) { const draw = () => { authors.replaceChildren(); const names = [...new Map(books.flatMap(authorNames).map(n=>[authorKey(n),n])).values()]; for(const n of names){const a=el("a","","premium-author");a.href="/editora/autores/?autor="+encodeURIComponent(authorKey(n));a.append(el("span",n.split(/\\s+/).slice(0,2).map(w=>w[0]).join(""),"author-monogram"),el("strong",n),el("span",text("Ver perfil →"),"muted"));authors.append(a);} }; draw(); document.addEventListener("editorial-language-change",draw); }
  if (areaKey) {
    books = books.filter((book) => categoryKey(book.category || "") === areaKey);
    document.addEventListener("editorial-language-change", renderArea);
    renderArea();
  } else if (books.length) {
    const categories = [...new Set(books.map((book) => book.category).filter(Boolean))];
    categories.sort((a, b) => a.localeCompare(b, "pt-BR"));
    for (const item of categories) category.add(new Option(item, item));
    document.addEventListener("editorial-language-change", render);
    byId("filters").hidden = false;
    render();
  } else {
    showState("Nenhuma obra publicada", "As próximas publicações serão apresentadas aqui.");
  }
} catch {
  showState("Catálogo temporariamente indisponível", "Atualize a página para tentar novamente.");
}
