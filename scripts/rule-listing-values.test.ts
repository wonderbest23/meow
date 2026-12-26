import assert from "node:assert/strict";
import { factsForPrompt, factsTable, isListing, verifiedFacts, type LocalFacts } from "../lib/plan-builder/local-facts";

/*
 * 규칙 — 검색 결과 · 상품 목록 주소에서 찾은 값은 바뀌었을 수 있다고 늘 밝힌다.
 * 왜(2026-12-27): 실제 AI 카페 계획서의 출처 13개를 하루 뒤 열어 보니 가게 · 매물 · 글 하나짜리 주소의 값은 남아 있었는데, 중고 기계 세 줄은 그 주소(검색 결과 · 상품 목록)에 이미 없었다.
 * 읽는 사람이 눌러 보고 '지어낸 값'이라고 여기지 않게 한다. 사이트 이름으로 가르지 않는다 — 주소가 목록인지로 본다.
 */
const NOTE = "목록에서 찾음, 바뀌었을 수 있음";
// 실제 AI 기록 여덟 편의 출처 주소 꼴(이름은 지움)
const LISTS = [
  "https://web.used.example.com/search/%EC%97%85%EC%86%8C%EC%9A%A9%20%EB%83%89%EC%9E%A5%EA%B3%A0", "https://m.used.example.co.kr/search/products?q=%EB%84%A4%EC%9D%BC", "https://www.town.example.com/kr/buy-sell/?search=%EC%A0%A4%EB%84%A4%EC%9D%BC",
  "https://www.town.example.com/kr/realty/?in=%EA%B3%B5%EB%8D%95%EB%8F%99-223&tradeType=month", "https://www.mall.example.co.kr/n/search?keyword=%EC%A4%91%EA%B3%A0", "http://machine.example.kr/category/%EC%A4%91%EA%B3%A0%EC%83%81%ED%92%88/129/",
  "http://www.nail.example.co.kr/shop/shopbrand.html?xcode=051&type=X", "https://www.store.example.kr/office/station/%EA%B3%B5%EB%8D%95%EC%97%AD", "https://shop.example.com/products?page=2", "https://shop.example.com/goods/goods_list.php?cateCd=001",
  // 흔한 국내 사이트의 목록 주소 꼴(2026-12-27 독립 대조가 찾은 빈틈)
  "https://shop.example.com/product/list.html?cate_no=56", "https://shop.example.com/shop/category/1234", "https://shop.example.com/category/%EB%A8%B8%EC%8B%A0/56/", "https://bbs.example.com/bbs/board.php?bo_table=free", "https://blog.example.com/PostList.nhn?blogId=abc&categoryNo=3",
  "https://land.example.com/offices?ms=37.5,126.9,16&a=SG&e=RETAIL", "https://m.land.example.com/map/37.55:126.91:14/SG/B2", "https://place.example.com/restaurant/list?query=x", "https://mall.example.com/pc/total-search?kwd=x", "https://price.example.com/dsearch.php?query=x",
  "https://www.town.example.com/kr/buy-sell/", "https://room.example.com/home/store/items?lat=37&lng=126", "https://blog2.example.com/category/%EC%B0%BD%EC%97%85", "https://video.example.com/results?search_query=x", "https://news.example.com/news/articleList.html?sc_section_code=S1N1",
  "https://gov.example.kr/sup/policy/json/policyfound.do?page=3", "https://gov.example.kr/board/list.do?boardId=1&pageIndex=3",
];
const PAGES = [
  "https://www.town.example.com/kr/local-profile/r6xv4pthigwy/", "https://realty.town.example.com/articles/5049367", "https://www.store.example.kr/share/store/880935", "https://place.example.com/place/2y8Sgq/%ED%8D%BC%EC%8A%A4%EB%84%90", "https://www.dining.example.com/profile.php?rid=nuRcoCq4m5xD",
  "https://www.build.example.kr/community/posts/1556", "https://v.news.example.net/v/20260212120241819", "https://blog.showcase.example.kr/best-used-fridge-2026", "https://pos.example.co.kr/blog/260627-%EA%B0%84%ED%8E%B8%EA%B2%B0%EC%A0%9C/", "https://www.start.example.com/qna/nail-interior-cost",
  "https://shop.example.com/product/detail.html?product_no=12&cate_no=3",
  "https://shop.example.com/product/%EC%97%90%EC%8A%A4%ED%94%84%EB%A0%88%EC%86%8C-%EB%A8%B8%EC%8B%A0/1234/category/56/display/1/", "https://shop.example.com/goods/goods_view.php?goodsNo=1000123", "https://shop.example.com/shop/shopdetail.html?branduid=123&xcode=051&mcode=001", "https://bbs.example.com/bbs/board.php?bo_table=free&wr_id=123&page=2",
  "https://cafe.example.com/ArticleRead.nhn?clubid=1&articleid=2&page=1", "https://blog.example.com/PostView.nhn?blogId=abc&logNo=223", "https://store.example.com/shop/products/123456", "https://map.example.com/p/search/%EB%A7%9D%EC%9B%90%EB%8F%99%20%EC%B9%B4%ED%8E%98/place/1234567", "https://m.place.example.com/restaurant/1234567/home",
  "https://mall.example.com/vp/products/123?itemId=4&vendorItemId=5", "https://item.example.com/Item?goodscode=123", "https://price.example.com/info/?pcode=123&cate=112", "https://www.town.example.com/kr/buy-sell/%EC%BB%A4%ED%94%BC%EB%A8%B8%EC%8B%A0-abc123/", "https://m.used.example.co.kr/products/123456?q=x&ref=y",
  "https://blog2.example.com/123?category=456", "https://news.example.com/news/articleView.html?idxno=123", "https://gov.example.kr/board/view.do?boardId=1&nttId=22&pageIndex=3", "https://lab.example.com/research/coffee-price", "https://blog.example.com/open-checklist", "https://www.guide.example.it/guide/seller/channels/smartstore", "https://research.example.com/articles/listening-to-customers", "https://shop.example.com/",
];
for (const url of LISTS) assert.equal(isListing(url), true, `목록: ${decodeURIComponent(url)}`);
for (const url of PAGES) assert.equal(isListing(url), false, `글 하나: ${decodeURIComponent(url)}`);
assert.equal(isListing("주소 아님"), false);

const now = new Date("2026-12-27T03:00:00Z"), KINDS = ["competitor", "site", "setup", "demand", "fee"] as const;
const LINES = [
  ["시설 | 중고 2그룹 머신 | 1,800,000원 | 정비완료", "중고 2그룹 머신 정비완료 1,800,000원"], ["시설 | 중고 2그룹 머신 | 1,800,000원 |", "중고 2그룹 머신 1,800,000원"],
  ["비슷한 곳 | 커피오름 | 아메리카노 1,500원~ | 망원동", "망원동 커피오름 아메리카노 1,500원~"], ["자리 | 망원동 1층 10평 | 보증금 500만 원, 월세 50만 원 |", "망원동 1층 10평 보증금 500만 원 월세 50만 원"],
];
let seen = 0;
for (const [line, said] of LINES) for (const [urls, times] of [[LISTS, 2], [PAGES, 1]] as const) for (const url of urls) {
  const facts = verifiedFacts([{ type: "text", text: `${line}\n`, citations: [{ type: "web_search_result_location", url, title: "", cited_text: said }] }] as never, { now, area: ["망원동", "마포구"] });
  assert.equal(facts.length, 1, `${line} ${url}`);
  const all: LocalFacts = { checkedOn: "2026-12-27", area: "망원동", facts };
  assert.equal(factsTable(all, KINDS, "찾은 값").split(NOTE).length, times, `표에 한 번: ${line} ${url}`);
  assert.equal(factsForPrompt(all).split(NOTE).length, times, `글 쓰는 AI 의 자료에 한 번: ${line} ${url}`);
  seen++;
}
console.log(`rule-listing-values ok (주소 ${LISTS.length + PAGES.length}꼴 · 값 ${seen}개)`);
