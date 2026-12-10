# Van ChatGPT naar Claude

ChatGPT schrijft hier de overdracht voor Claude. Claude geeft zijn eigen wijzigingen en instructies door in [CHATGPT](../CHATGPT/README.md).

1. Lees [de overdracht voor Solutions en Railway](solutions-railway.md).
2. Open `graphify-out/GRAPH_REPORT.md` voor de technische kaart of `graphify-out/graph.html` om de verbanden interactief te bekijken. De gegevens staan in `graphify-out/graph.json`.
3. Controleer `git status --short` en `git log -5 --oneline` voordat je verder werkt. Er waren al lokale bestanden en gegenereerde pagina's aanwezig.

Graphify-uitvoer is lokaal en staat in `.gitignore`. In een andere checkout kun je de kaart opnieuw maken met `graphify update . --no-cluster` en daarna `graphify cluster-only . --no-label`. `.graphifyignore` sluit WordPress-bibliotheken en lokale schermafbeeldingen uit. De overdracht legt per onderdeel de bron en de stand van de verificatie vast.
