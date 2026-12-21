# Jule-Jeopardy online

Jeopardy-spill med julespørsmål, løpebane og pall – for storskjerm (TV/prosjektor) og host-panel på mobil/PC.
Flere kan spille hver sin runde samtidig: hvert spill har en egen 4-bokstavers romkode.

## Slik spiller man
1. Gi lagene navn på forsiden. Du kan også legge til eller fjerne lag og laste opp valgfrie bilder.
2. Trykk **Start / fortsett spill** for å åpne host-panelet. Lagene kan også endres der.
3. Åpne **storskjermen** fra host-panelet på TV/prosjektor.
4. Bruk host-panelet til å avsløre lag, åpne spørsmål, vise svar og gi poeng.
   På storskjermen kan Enter/mellomrom gå videre i lagavsløring og pall.

## Kjøre lokalt
```
npm install
npm start        # http://localhost:3000
```

## Legge ut på nett
Appen trenger en kjørende Node-server med WebSocket (ikke GitHub Pages/Netlify).
`render.yaml` er klar for [Render](https://render.com): «New → Blueprint» og pek på repoet.
Railway og Fly.io fungerer også (`npm start`, leser `PORT`).

## Gode å vite
- Spilltilstanden lagres i nettleseren, men nullstilles automatisk når serveren startes på nytt. En vanlig sideoppdatering beholder spillet.
- Lagbilder skaleres ned i nettleseren (maks 700 px) og lastes opp som JPEG (maks 800 kB).
- Alle med romkoden kan styre spillet (det er ingen host-passord).
- Spørsmålene ligger i `questions.json` (felles for alle rom). Julekalender-bilder ligger i `public/calendar/`, baklengs-sangene i `public/audio/`.
