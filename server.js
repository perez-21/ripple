const express = require("express");
const path = require("path");
const dotenv = require("dotenv")
const axios = require("axios");
const querystring = require("querystring");
const { generateRandomString } = require('./utils');
const { cache } = require("ejs");


dotenv.config();

const app = express();
const port = 3033;

const client_id = process.env.SPOTIFY_CLIENT_ID
const redirect_uri = process.env.SPOTIFY_REDIRECT_URI
const client_secret = process.env.SPOTIFY_CLIENT_SECRET

const users = [];
// app.use()
app.set("view engine", "ejs")
app.use(express.static(path.join(__dirname, 'public')))

app.get('/', (req, res) => {
  res.render('index');
});

app.get('/auth', async function(req, res) {

  var state = generateRandomString(16);
  var scope = 'user-read-private user-read-email user-library-read playlist-read-private playlist-modify-public playlist-modify-private';

  res.redirect('https://accounts.spotify.com/authorize?' +
    querystring.stringify({
      response_type: 'code',
      client_id: client_id,
      scope: scope,
      redirect_uri: redirect_uri,
      state: state
    }));
});
app.get("/auth/callback", async function (req, res) {
  const { code, state, error } = req.query;
  // TODO: compare state
  if (error || !code) {
    return res.send(`Ran into a problem: ${error}`);
  }

  const response = await axios.post(
    "https://accounts.spotify.com/api/token",
    { code, redirect_uri, grant_type: "authorization_code" },
    {
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        Authorization:
          "Basic " +
          new Buffer.from(client_id + ":" + client_secret).toString("base64"),
      },
    }
  );

  const { status, data } = response;
  if (status !== 200) {
    return res.send(`Ran into a problem: failed to get access token`);
  }

  const { access_token, expires_in, refresh_token } = data;
  res.redirect('/me?' + querystring.stringify({
    access_token,
    expires_in,
    refresh_token
  }));

});
app.get('/me', async function(req, res) {
  const { access_token, expires_in, refresh_token } = req.query;

  if (!access_token) {
    return res.send(`Ran into a problem: failed to get access token`);
  }
  console.log(access_token);
  
  response = await axios.get('https://api.spotify.com/v1/me', {headers: {
    'Authorization': `Bearer ${access_token}`
  }});

  if (!response.status || response.status !== 200) {
    return res.send(`Ran into a problem: failed to fetch profile`);
  }

  data = response.data;
  const name = data.display_name;
  const userId = data.id;

  res.render('me', {name, access_token, userId});
  
});

app.get('/me/liked/convert', async function(req, res) {

  const { userId, access_token, expires_in, refresh_token } = req.query;

  if(!access_token) {
    return res.send('Ran into a problem: no access token provided');
  }

  if (!userId) {
    return res.send('Ran into a problem: user ID not found');
  }

  let response = await axios.get('https://api.spotify.com/v1/me/tracks?limit=20&offset=0', {headers: {
    'Authorization': `Bearer ${access_token}`
  }});

  if (!response.status || response.status !== 200) {
    return res.send(`Ran into a problem: failed to fetch playlists`);
  }


  let data = response.data;
  const tracks = data.items;

  while (data.next) {
    response = await axios.get(
      data.next,
      {
        headers: {
          Authorization: `Bearer ${access_token}`,
        },
      }
    );

    if (!response.status || response.status !== 200) {
      return res.send(`Ran into a problem: failed to fetch playlists`);
    }

    data = response.data;
    tracks.push(...data.items);
    setTimeout(() => {console.log(tracks.length)}, 150);
  }

  const trackURIs = tracks.map((item) => {
    return item.track.uri
  });

  let result = await createPlaylist(`Liked songs-${Date.now()}`, userId, false, false, 'Created by Ripple', access_token );

  if (!result.success) {
    return res.send('Ran into a problem converting liked songs to playlist');
  }

  const newPlaylist = result.data;

  result = await addTracksToPlaylist(newPlaylist.id, trackURIs, access_token);

  if (!result.success) {
    return res.send('Ran into a problem converting liked songs to playlist');
  }


  res.render('convert', {playlist: {url: newPlaylist.external_urls.spotify, }, cache: true});

});

async function createPlaylist(name, userId, public, collaborative, description, access_token) {

  if (!name || !userId || !description || !access_token) {
    return {success: false, message: 'Incomplete parameters'};
  }

  const response = await axios.post(`https://api.spotify.com/v1/users/${userId}/playlists`, {name, description, public, collaborative}, {headers: {
    'Authorization': `Bearer ${access_token}`
  }});

  if (!response.data.id) {
    return {success: false, message: 'I dunno'};
  }

  return {success: true, data: response.data};
}

async function addTracksToPlaylist(playlistId, tracks, access_token) {
  if (!tracks || !playlistId || !access_token) {
    return { success: false, message: "Incomplete parameters" };
  }

  let length = tracks.length
  while (length > 0) {

    let uris = null;
    if (length > 100) {
      uris = tracks.toSpliced(100);
    }
    else {
      uris = tracks.slice(0, length);
    }
    const response = await axios.post(
      `https://api.spotify.com/v1/playlists/${playlistId}/tracks`,
      { uris },
      {
        headers: {
          Authorization: `Bearer ${access_token}`,
        },
      }
    );

    if (!response.data.snapshot_id) {
      return { success: false, message: "I dunno" };
    }

    length -= 100;
  }

  return { success: true };
}

app.get('/me/playlists', async function(req, res) {

  const { access_token, expires_in, refresh_token } = req.query;

  if(!access_token) {
    return res.send('Ran into a problem: no access token provided');
  }

  const response = await axios.get('https://api.spotify.com/v1/me/playlists', {headers: {
    'Authorization': `Bearer ${access_token}`
  }});

  if (!response.status || response.status !== 200) {
    return res.send(`Ran into a problem: failed to fetch playlists`);
  }

  const data = response.data;

  res.render('playlists', {playlists: data.items, cache: true});

});


app.listen(port, () => {
  console.log(`listening on port: ${port}`);
})