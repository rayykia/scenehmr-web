import citation from '../../data/citation.bib?raw';

export function GET() {
  return new Response(citation, {
    headers: { 'Content-Type': 'application/x-bibtex; charset=utf-8' },
  });
}
