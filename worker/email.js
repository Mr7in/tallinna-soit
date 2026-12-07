// The two emails the game sends, through Resend. Estonian or English by the player's language.

const TEXT = {
	confirm: {
		et: { subject: 'Kinnita oma Tallinn Racingu konto', title: 'Kinnita oma e-post', body: 'Tere! Sinu Tallinn Racingu konto on peaaegu valmis. Vajuta nuppu, siis lähevad sinu ringiajad edetabelisse.', button: 'KINNITA JA SÕIDA', foot: 'Kui sa seda kontot ei loonud, siis jäta see kiri tähelepanuta.' },
		en: { subject: 'Confirm your Tallinn Racing account', title: 'Confirm your email', body: 'Hi! Your Tallinn Racing account is almost ready. Press the button and your lap times will go on the leaderboard.', button: 'CONFIRM AND DRIVE', foot: 'If you did not create this account, ignore this email.' },
	},
	reset: {
		et: { subject: 'Tallinn Racingu salasõna vahetamine', title: 'Vaheta salasõna', body: 'Keegi palus sinu Tallinn Racingu konto salasõna vahetada. Vajuta nuppu ja vali uus salasõna. Link kehtib ühe tunni.', button: 'VALI UUS SALASÕNA', foot: 'Kui see ei olnud sina, siis jäta see kiri tähelepanuta. Sinu salasõna jääb samaks.' },
		en: { subject: 'Reset your Tallinn Racing password', title: 'Reset your password', body: 'Someone asked to reset the password of your Tallinn Racing account. Press the button and choose a new one. The link works for one hour.', button: 'CHOOSE A NEW PASSWORD', foot: 'If this was not you, ignore this email. Your password stays the same.' },
	},
	// a street record taken from its holder (Dec 2026, career.js "Tänavarekordid"); %street, %by and %time are filled in
	beaten: {
		et: { subject: 'Sinu rekord tänaval %street on läinud', title: '%by võttis su rekordi', body: '%by sõitis tänava %street läbi ajaga %time ja on nüüd sinust kiirem. Tänav ootab sind tagasi.', button: 'VÕTA REKORD TAGASI', foot: 'Sa said selle kirja, sest sinu nimi oli selle tänava rekordi juures. Kirju tuleb kõige rohkem üks päevas.' },
		en: { subject: 'Your record on %street is gone', title: '%by took your record', body: '%by drove %street in %time and is now faster than you. The street is waiting for you.', button: 'TAKE IT BACK', foot: 'You got this email because your name was on this street record. At most one email a day.' },
	},
};

const esc = s => String( s ).replace( /[&<>"]/g, c => ( { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } )[ c ] );

function html( m, lang, link, origin ) {

	const cell = 'font-family:Arial,Helvetica,sans-serif;padding-left:36px;padding-right:36px;';
	return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Tallinn Racing</title>
</head>
<body style="margin:0;padding:0;background-color:#0b0c10;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b0c10" style="background-color:#0b0c10;">
  <tr>
    <td align="center" style="padding:32px 12px;">
      <table width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#12151b" style="max-width:600px;width:100%;background-color:#12151b;">
        <tr>
          <td align="center" bgcolor="#12151b" style="background-color:#12151b;">
            <img src="${esc( origin )}/logo.png" width="600" height="150" alt="Tallinn Racing" border="0" style="display:block;width:100%;max-width:600px;height:auto;">
          </td>
        </tr>
        <tr>
          <td style="${cell}padding-top:8px;padding-bottom:8px;font-size:22px;line-height:30px;color:#eef0f2;font-weight:bold;">${esc( m.title )}</td>
        </tr>
        <tr>
          <td style="${cell}padding-top:4px;padding-bottom:20px;font-size:16px;line-height:24px;color:#c9cdd3;">${esc( m.body )}</td>
        </tr>
        <tr>
          <td align="left" style="padding:0 36px 28px 36px;">
            <table cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td bgcolor="#e0442e" style="background-color:#e0442e;">
                  <a href="${esc( link )}" style="display:inline-block;padding:14px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:20px;color:#ffffff;font-weight:bold;text-decoration:none;letter-spacing:2px;">${esc( m.button )}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="${cell}padding-top:0;padding-bottom:28px;font-size:13px;line-height:20px;color:#8a8f98;">${esc( m.foot )}</td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

}

// kind: 'confirm' or 'reset'. Returns true when Resend took the email.
export async function sendMail( env, kind, lang, to, link, origin, vars = null ) {

	if ( ! env.RESEND_API_KEY ) return false;
	let m = TEXT[ kind ][ lang === 'en' ? 'en' : 'et' ];
	if ( vars ) m = Object.fromEntries( Object.entries( m ).map( ( [ k, v ] ) => [ k, v.replace( /%(\w+)/g, ( a, n ) => vars[ n ] ?? a ) ] ) );
	const r = await fetch( 'https://api.resend.com/emails', {
		method: 'POST',
		headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
		body: JSON.stringify( { from: env.MAIL_FROM, to: [ to ], subject: m.subject, html: html( m, lang === 'en' ? 'en' : 'et', link, origin ), text: m.title + '\n\n' + m.body + '\n\n' + link + '\n\n' + m.foot } ),
	} );
	if ( ! r.ok ) console.error( 'resend', r.status, await r.text() );
	return r.ok;

}
