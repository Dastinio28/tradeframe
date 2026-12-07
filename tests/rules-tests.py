# Firestore rules positive/negative tests, run against the Firebase Rules API
# (projects/<id>:test). No Java, no emulator, no production writes.
# Usage: python tests/rules-tests.py   (needs `firebase login` done once)
import json, os, sys, urllib.request, urllib.parse, urllib.error
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = open(os.path.join(HERE, '..', 'firestore.rules'), encoding='utf-8').read()
P = 'mon-trading-journal'
cfg = json.load(open(os.path.expanduser('~/.config/configstore/firebase-tools.json')))
body = urllib.parse.urlencode({
    'grant_type': 'refresh_token', 'refresh_token': cfg['tokens']['refresh_token'],
    'client_id': '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com',
    'client_secret': 'j9iVZfS8kkCEFUPaAeJV0sAi'}).encode()
TOK = json.load(urllib.request.urlopen(urllib.request.Request('https://oauth2.googleapis.com/token', body)))['access_token']
D = '/databases/(default)/documents/'


def au(uid, verified=True, email=None):
    return {'uid': uid, 'token': {'email_verified': verified, 'email': email or (uid + '@example.org')}}


A, B = au('alice'), au('bob')
AU = au('alice', False)
FOUNDER = au('fdr', True, 'owner@example.com')
import datetime
NOW = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
DAY = NOW[:10]
cases = []
ALLOW, DENY = 'ALLOW', 'DENY'


def t(name, exp, method, path, auth=None, data=None, old=None):
    c = {'expectation': exp, 'request': {'method': method, 'path': D + path, 'time': NOW}}
    if auth:
        c['request']['auth'] = auth
    if data is not None:
        c['request']['resource'] = {'data': data}
    if old is not None:
        c['resource'] = {'data': old}
    c['_n'] = name
    cases.append(c)


# --- Tradeframe: isolation between users
t('owner reads own user doc', ALLOW, 'get', 'users/alice', A)
t('other user cannot read user doc', DENY, 'get', 'users/alice', B)
t('anonymous cannot read user doc', DENY, 'get', 'users/alice')
t('other user cannot read trade', DENY, 'get', 'users/alice/accounts/a1/trades/t1', B)
t('other user cannot list trades', DENY, 'list', 'users/alice/accounts/a1/trades', B)
t('other user cannot read calNotes', DENY, 'get', 'users/alice/accounts/a1/calNotes/month-2026-10', B)
t('other user cannot read meta', DENY, 'get', 'users/alice/accounts/a1/meta/state', B)
t('other user cannot delete trade', DENY, 'delete', 'users/alice/accounts/a1/trades/t1', B)
t('other user cannot delete user doc', DENY, 'delete', 'users/alice', B)
t('owner reads own trade', ALLOW, 'get', 'users/alice/accounts/a1/trades/t1', A)
t('owner deletes own trade', ALLOW, 'delete', 'users/alice/accounts/a1/trades/t1', A)
# --- Tradeframe: writes
t('raster screenshot accepted', ALLOW, 'create', 'users/alice/accounts/a1/trades/t9', A, {'asset': 'ES', 'image': 'data:image/jpeg;base64,AAAA'})
t('svg screenshot refused (scriptable)', DENY, 'create', 'users/alice/accounts/a1/trades/t9', A, {'asset': 'ES', 'image': 'data:image/svg+xml;base64,PHN2Zz4='})
t('html disguised as image refused', DENY, 'update', 'users/alice/accounts/a1/calNotes/month-2026-10', A, {'text': 'x', 'image': 'data:text/html;base64,PGI+'}, {})
t('client cannot grant itself Pro on update', DENY, 'update', 'users/alice', A, {'subscription': {'plan': 'unlimited'}}, {'activeAccountId': 'a1'})
t('client cannot create user doc with Pro', DENY, 'create', 'users/alice', A, {'subscription': {'plan': 'unlimited'}})
t('client cannot read codes', DENY, 'get', 'codes/ANY', A)
t('client cannot read billingEvents', DENY, 'get', 'billingEvents/x', A)
t('self-referral refused', DENY, 'create', 'referralClaims/alice' + 'x' * 20, au('alice' + 'x' * 20), {'referrer': 'alice' + 'x' * 20, 'createdAt': NOW})
t('owner saves course progress', ALLOW, 'update', 'users/alice', A, {'courses': {'risk-management': {'d': True, 't': 1}}}, {'activeAccountId': 'a1'})
t('owner creates user doc with course progress', ALLOW, 'create', 'users/alice', A, {'courses': {'position-sizing': {'d': True, 't': 2}}})
t('unverified owner cannot save course progress', DENY, 'update', 'users/alice', AU, {'courses': {'risk-management': {'d': True, 't': 1}}}, {})
t('other user cannot write alice course progress', DENY, 'update', 'users/alice', B, {'courses': {'risk-management': {'d': True, 't': 1}}}, {})
t('courses must be a map', DENY, 'update', 'users/alice', A, {'courses': 'x' * 100}, {})
t('oversized courses map refused', DENY, 'update', 'users/alice', A, {'courses': {('c%d' % i): {'d': True, 't': i} for i in range(41)}}, {})
t('owner saves prefs', ALLOW, 'update', 'users/alice', A, {'prefs': {'theme': {'v': 'light', 't': 5}, 'nav': {'v': '{"risk":false}', 't': 5}, 'hideTv': {'v': '1790000000000', 't': 5}}}, {'activeAccountId': 'a1'})
t('owner creates user doc with prefs', ALLOW, 'create', 'users/alice', A, {'prefs': {'exp_acc_1': {'v': '0', 't': 5}}})
t('pref removal (v null) allowed', ALLOW, 'update', 'users/alice', A, {'prefs': {'sk_acc_1': {'v': None, 't': 6}}}, {})
t('unverified owner cannot save prefs', DENY, 'update', 'users/alice', AU, {'prefs': {'theme': {'v': 'dark', 't': 5}}}, {})
t('other user cannot write alice prefs', DENY, 'update', 'users/alice', B, {'prefs': {'theme': {'v': 'dark', 't': 5}}}, {})
t('prefs must be a map', DENY, 'update', 'users/alice', A, {'prefs': 'x' * 100}, {})
t('oversized prefs map refused', DENY, 'update', 'users/alice', A, {'prefs': {('k%d' % i): {'v': '1', 't': i} for i in range(61)}}, {})
t('theme must be light/dark', DENY, 'update', 'users/alice', A, {'prefs': {'theme': {'v': 'neon', 't': 5}}}, {})
t('theme must be a map', DENY, 'update', 'users/alice', A, {'prefs': {'theme': 'light'}}, {})
t('nav removal (v null) allowed', ALLOW, 'update', 'users/alice', A, {'prefs': {'nav': {'v': None, 't': 7}}}, {})
t('nav value capped', DENY, 'update', 'users/alice', A, {'prefs': {'nav': {'v': 'x' * 2001, 't': 5}}}, {})
t('prefs cannot smuggle subscription', DENY, 'update', 'users/alice', A, {'prefs': {'theme': {'v': 'dark', 't': 5}}, 'subscription': {'plan': 'unlimited'}}, {})
t('verified owner creates trade', ALLOW, 'create', 'users/alice/accounts/a1/trades/t1', A, {'asset': 'ES', 'notes': 'ok'})
t('unverified owner cannot create trade', DENY, 'create', 'users/alice/accounts/a1/trades/t1', AU, {'asset': 'ES'})
t('other user cannot create trade in alice tree', DENY, 'create', 'users/alice/accounts/a1/trades/t1', B, {'asset': 'ES'})
t('anonymous cannot create trade', DENY, 'create', 'users/alice/accounts/a1/trades/t1', None, {'asset': 'ES'})
t('other user cannot update alice trade', DENY, 'update', 'users/alice/accounts/a1/trades/t1', B, {'asset': 'X'}, {'asset': 'ES'})
t('oversized notes refused', DENY, 'create', 'users/alice/accounts/a1/trades/t1', A, {'notes': 'x' * 20001})
t('non-image data URL refused', DENY, 'create', 'users/alice/accounts/a1/trades/t1', A, {'image': 'http://evil/x.png'})
t('valid image data URL accepted', ALLOW, 'create', 'users/alice/accounts/a1/trades/t1', A, {'image': 'data:image/png;base64,AAAA'})
t('oversized image refused', DENY, 'create', 'users/alice/accounts/a1/trades/t1', A, {'image': 'data:image/png;base64,' + 'A' * 400001})
t('meta/state accepted', ALLOW, 'create', 'users/alice/accounts/a1/meta/state', A, {'rules': []})
t('meta/other id refused', DENY, 'create', 'users/alice/accounts/a1/meta/spam1', A, {'x': 1})
t('unknown deep path write refused', DENY, 'create', 'users/alice/accounts/a1/junk/j1', A, {'x': 1})
# --- Pro cannot be self-granted
t('create user doc with subscription refused', DENY, 'create', 'users/alice', A, {'subscription': {'tier': 'pro'}})
t('create user doc without subscription accepted', ALLOW, 'create', 'users/alice', A, {'onboarded': True})
t('update adds subscription refused', DENY, 'update', 'users/alice', A, {'onboarded': True, 'subscription': {'tier': 'pro'}}, {'onboarded': True})
t('update changes subscription refused', DENY, 'update', 'users/alice', A, {'subscription': {'tier': 'pro'}}, {'subscription': {'tier': 'free'}})
t('update other field accepted', ALLOW, 'update', 'users/alice', A, {'onboarded': False, 'subscription': {'tier': 'free'}}, {'onboarded': True, 'subscription': {'tier': 'free'}})
# --- Trusted-backend collections: no client access
for col, d in [('codes', 'X'), ('billingEvents', 'e1'), ('redeemAttempts', 'alice'), ('opsUsage', 'u1')]:
    t(col + ' client write refused', DENY, 'create', col + '/' + d, A, {'a': 1})
    t(col + ' client read refused', DENY, 'get', col + '/' + d, A)
t('tradeframeUsers client write refused', DENY, 'create', 'tradeframeUsers/alice', A, {'a': 1})
t('tradeframeUsers read by non-owner refused', DENY, 'get', 'tradeframeUsers/alice', B)
t('unknown collection read refused', DENY, 'get', 'secret/x', A)
t('unknown collection write refused', DENY, 'create', 'secret/x', A, {'a': 1})
# --- Stats counters
t('stats create with +1 accepted', ALLOW, 'create', 'tradeframeStats/' + DAY, None, {'landingViews': 1})
t('stats create with +5 refused', DENY, 'create', 'tradeframeStats/' + DAY, None, {'landingViews': 5})
t('stats foreign key refused', DENY, 'create', 'tradeframeStats/' + DAY, None, {'evil': 1})
t('stats delete refused', DENY, 'delete', 'tradeframeStats/' + DAY, A)
t('stats read by stranger refused', DENY, 'get', 'tradeframeStats/' + DAY, B)
t('snapweekStats read by stranger refused', DENY, 'get', 'snapweekStats/' + DAY, B)
t('snapweekStats +8 refused', DENY, 'update', 'snapweekStats/' + DAY, None, {'posts': 9}, {'posts': 1})
t('snapweekStats +1 accepted', ALLOW, 'update', 'snapweekStats/' + DAY, None, {'posts': 2}, {'posts': 1})
# --- SnapWeek isolation
t('public profile readable by member', ALLOW, 'get', 'snapweekPublic/alice', B)
t('public profile unreadable anonymous', DENY, 'get', 'snapweekPublic/alice')
t('member cannot write another profile', DENY, 'update', 'snapweekPublic/alice', B, {'handle': 'x', 'handleLower': 'x', 'isPrivate': False}, {'handle': 'a'})
t('member cannot delete another profile', DENY, 'delete', 'snapweekPublic/alice', B, None, {'handle': 'a'})
t('hidden flag on create refused', DENY, 'create', 'snapweekPublic/alice', A, {'handle': 'a', 'handleLower': 'a', 'isPrivate': False, 'hidden': True})
t('handle claim for other uid refused', DENY, 'create', 'snapweekHandles/zed', A, {'uid': 'bob'})
t('handle release by non-owner refused', DENY, 'delete', 'snapweekHandles/zed', B, None, {'uid': 'alice'})
t('reports cannot be read', DENY, 'get', 'snapweekReports/r1', A)
t('report spoofing reporter refused', DENY, 'create', 'snapweekReports/r1', A, {'targetUid': 'x', 'reporterUid': 'bob', 'reason': 'r', 'createdAt': 1})
t('report extra field refused', DENY, 'create', 'snapweekReports/r1', A, {'targetUid': 'x', 'reporterUid': 'alice', 'reason': 'r', 'createdAt': 1, 'x': 1})
t('report valid accepted', ALLOW, 'create', 'snapweekReports/alice_x_acct', A, {'targetUid': 'x', 'reporterUid': 'alice', 'reason': 'r', 'createdAt': 1})
t('report anonymous refused', DENY, 'create', 'snapweekReports/r1', None, {'targetUid': 'x', 'reporterUid': 'alice', 'reason': 'r', 'createdAt': 1})
t('private tree readable by other refused', DENY, 'get', 'snapweek/alice/settings/s1', B)
t('private tree list by other refused', DENY, 'list', 'snapweek/alice/settings', B)
t('private tree write by other refused', DENY, 'create', 'snapweek/alice/settings/s1', B, {'a': 1})
t('private tree write by owner accepted', ALLOW, 'create', 'snapweek/alice/settings/s1', A, {'a': 1})
t('photo delete by non-owner refused', DENY, 'delete', 'snapweekPhotos/p1', B, None, {'ownerUid': 'alice'})
t('photo delete by owner accepted', ALLOW, 'delete', 'snapweekPhotos/p1', A, None, {'ownerUid': 'alice'})
t('photo edit by non-owner refused', DENY, 'update', 'snapweekPhotos/p1', B, {'ownerUid': 'alice', 'likeCount': 99}, {'ownerUid': 'alice', 'likeCount': 0})
t('like as another user refused', DENY, 'create', 'snapweekPhotos/p1/likes/bob', A, {'createdAt': 1})
t('save of another user unreadable', DENY, 'get', 'snapweekPhotos/p1/saves/bob', A)
t('view as another user refused', DENY, 'create', 'snapweekPhotos/p1/views/bob', A, {'at': 1})
t('notifications of another user unreadable', DENY, 'get', 'snapweekNotifs/alice/items/n1', B)
t('notifications of another user undeletable', DENY, 'delete', 'snapweekNotifs/alice/items/n1', B)
t('post quota of another unreadable', DENY, 'get', 'snapweekPostQuota/alice', B)
t('post quota never deletable', DENY, 'delete', 'snapweekPostQuota/alice', A)
t('comment gate of another unreadable', DENY, 'get', 'snapweekCommentGate/alice', B)
t('follow delete by non-follower refused', DENY, 'delete', 'snapweekFollows/e1', B, None, {'followerUid': 'alice'})
t('friend pair unreadable by outsider', DENY, 'get', 'snapweekFriends/alice_carol', B, None, {'members': ['alice', 'carol']})
t('friend pair readable by member', ALLOW, 'get', 'snapweekFriends/alice_carol', A, None, {'members': ['alice', 'carol']})
t('like journal delete by non-author refused', DENY, 'delete', 'snapweekLikes/l1', B, None, {'uid': 'alice'})
t('idea delete by non-author refused', DENY, 'delete', 'snapweekIdeas/i1', B, None, {'authorUid': 'alice'})
import time as _time
_MS = int(_time.time() * 1000)
_DAYN = _MS // 86400000
_IDEA = {'authorUid': 'alice', 'authorName': 'Alice', 'text': 'A real idea of at least twenty characters.', 'createdAt': _MS, 'votes': 0}
t('idea create with client payload accepted', ALLOW, 'create', 'snapweekIdeas/alice_%d_1' % _DAYN, A, _IDEA)
t('idea create slot 3 accepted', ALLOW, 'create', 'snapweekIdeas/alice_%d_3' % _DAYN, A, _IDEA)
t('idea create slot 4 refused', DENY, 'create', 'snapweekIdeas/alice_%d_4' % _DAYN, A, _IDEA)
t('idea create with stale day id refused', DENY, 'create', 'snapweekIdeas/alice_%d_1' % (_DAYN - 1), A, _IDEA)
t('idea create under another uid refused', DENY, 'create', 'snapweekIdeas/bob_%d_1' % _DAYN, A, _IDEA)
t('idea create too short refused', DENY, 'create', 'snapweekIdeas/alice_%d_1' % _DAYN, A, dict(_IDEA, text='short'))
t('idea create with extra field refused', DENY, 'create', 'snapweekIdeas/alice_%d_1' % _DAYN, A, dict(_IDEA, extra=1))
t('idea create with votes 5 refused', DENY, 'create', 'snapweekIdeas/alice_%d_1' % _DAYN, A, dict(_IDEA, votes=5))
t('idea create anonymous refused', DENY, 'create', 'snapweekIdeas/alice_%d_1' % _DAYN, None, _IDEA)
t('highlight edit by non-owner refused', DENY, 'update', 'snapweekHighlights/h1', B, {'ownerUid': 'alice'}, {'ownerUid': 'alice'})
t('highlight delete by non-owner refused', DENY, 'delete', 'snapweekHighlights/h1', B, None, {'ownerUid': 'alice'})
# --- SnapWeek: membres bloques (snapweek/{uid}/blocks)
BK = {'handle': 'bob', 'name': 'Bob', 'createdAt': 1, 'updatedAt': 1}
t('block: owner creates', ALLOW, 'create', 'snapweek/alice/blocks/bob', A, BK)
t('block: owner reads', ALLOW, 'get', 'snapweek/alice/blocks/bob', A)
t('block: owner deletes', ALLOW, 'delete', 'snapweek/alice/blocks/bob', A)
t('block: blocked member cannot read', DENY, 'get', 'snapweek/alice/blocks/bob', B)
t('block: stranger cannot create in other tree', DENY, 'create', 'snapweek/alice/blocks/carl', B, BK)
t('block: self-block refused', DENY, 'create', 'snapweek/alice/blocks/alice', A, BK)
t('block: foreign field refused', DENY, 'create', 'snapweek/alice/blocks/bob', A, dict(BK, evil=1))
t('block: anonymous refused', DENY, 'get', 'snapweek/alice/blocks/bob')
t('snapweek generic doc still writable by owner', ALLOW, 'create', 'snapweek/alice/prefs/p1', A, {'a': 'x'})
t('snapweek generic doc refused for other user', DENY, 'create', 'snapweek/alice/prefs/p1', B, {'a': 'x'})
# --- Founders / signups
t('founder list readable by stranger refused', DENY, 'get', 'snapweekFounders/x@example.org', B)
t('founder self-add by stranger refused', DENY, 'create', 'snapweekFounders/bob@example.org', B, {'addedBy': 'bob@example.org', 'addedAt': 1})
t('signups readable by stranger refused', DENY, 'get', 'snapweekSignups/alice', B)
t('signups list by stranger refused', DENY, 'list', 'snapweekSignups', B)
t('signups readable by founder', ALLOW, 'get', 'snapweekSignups/alice', FOUNDER)
t('signups update refused even for owner', DENY, 'update', 'snapweekSignups/alice', A, {'email': 'x'}, {'email': 'alice@example.org'})
t('signup deleted by owner (GDPR) accepted', ALLOW, 'delete', 'snapweekSignups/alice', A)
t('signup deleted by other refused', DENY, 'delete', 'snapweekSignups/alice', B)
t('referral claim update refused', DENY, 'update', 'referralClaims/alice', A, {'referrerUid': 'x'}, {'referrerUid': 'y'})

NOBAN = [{'function': 'exists', 'args': [{'exactValue': D.rstrip('/').replace('(default)', '(default)') + '/snapweekBans/' + u}], 'result': {'value': False}} for u in ('alice', 'bob')]
for c in cases:
    c.setdefault('functionMocks', NOBAN)
suite = {'testSuite': {'testCases': [{k: v for k, v in c.items() if k != '_n'} for c in cases]},
         'source': {'files': [{'name': 'firestore.rules', 'content': SRC}]}}
req = urllib.request.Request('https://firebaserules.googleapis.com/v1/projects/%s:test' % P, json.dumps(suite).encode(),
                             {'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json'})
try:
    res = json.load(urllib.request.urlopen(req))
except urllib.error.HTTPError as e:
    print(e.read().decode()[:2000])
    sys.exit(2)
if res.get('issues'):
    print('RULES ISSUES:', json.dumps(res['issues'][:5])[:1500])
fails = 0
for c, r in zip(cases, res.get('testResults', [])):
    if r.get('state') != 'SUCCESS':
        fails += 1
        print('FAIL', c['_n'], '->', r.get('state'), json.dumps(r.get('errorPosition') or r.get('debugMessages') or r.get('functionCalls') or '')[:300])
print('%d/%d passed' % (len(cases) - fails, len(cases)))
sys.exit(1 if fails else 0)
