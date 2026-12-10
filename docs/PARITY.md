# Python parity check

The Python library, [`identique/idnumbers`](https://github.com/identique/idnumbers), is the source
of truth for this port. CI's `parity` job checks that the two libraries agree on which inputs are
valid, so a validation change here can't silently drift from Python
([#133](https://github.com/identique/idnumbers-npm/issues/133)).

## What it compares

- **Primary validity only.** For each test vector it compares `validateNationalId(country, input).isValid`
  with the mapped Python class's `validate(input)`. It does not compare `parse()` output, failure
  reasons, metadata, standalone checksum methods or secondary APIs. Direct FRA/NOR parse checks
  ([#339](https://github.com/identique/idnumbers-npm/issues/339)), FRA gender/department work
  ([#268](https://github.com/identique/idnumbers-npm/issues/268)) and the secondary/API proposal
  ([#289](https://github.com/identique/idnumbers-npm/issues/289)) remain separate scopes.
- **Against released Python 1.24.0.** CI checks out the exact release commit
  `1ab0237943a88d1f9e7e8643f08188d183f416bf` into `idnumbers-python/`, so a change upstream can't fail an
  unrelated run. Moving the pin means refreshing the allowlist in the same change. CI checks the
  SHA and tracked/untracked/ignored cleanliness before and after comparison, and disables Python
  bytecode writes with `PYTHONDONTWRITEBYTECODE=1`.
- **All 85 registered countries.** Each one has a corpus entry. `tsOnlyCountries` in
  `parity/allowlist.json` is empty now; a country the Python library lacks would be listed there and
  not compared. SAU's `2000000007` carve-out ([#280](https://github.com/identique/idnumbers-npm/issues/280))
  makes TS accept an id that fails the Luhn check. It matches Python only because Python's SAU
  validator does not check Luhn at all; the other Luhn failures are allowlisted
  ([#323](https://github.com/identique/idnumbers-npm/issues/323)).

## Run it locally

From the Node repository after `npm ci`, use a separate temporary Python checkout so your
existing worktree is untouched:

```bash
(
  set -eu
  python_sha=1ab0237943a88d1f9e7e8643f08188d183f416bf
  scratch_dir="$(mktemp -d)"
  trap 'rm -rf -- "$scratch_dir"' EXIT
  python_dir="$scratch_dir/idnumbers-python"
  git clone --no-checkout https://github.com/identique/idnumbers.git "$python_dir"
  git -C "$python_dir" checkout --detach "$python_sha"

  verify_checkout() {
    python_head="$(git -C "$python_dir" rev-parse HEAD)"
    python_status="$(git -C "$python_dir" status --porcelain=v1 --untracked-files=all --ignored)"
    test "$python_head" = "$python_sha"
    test -z "$python_status"
  }

  verify_checkout
  parity_status=0
  PYTHONDONTWRITEBYTECODE=1 IDNUMBERS_PYTHON_PATH="$python_dir" npm run parity || parity_status=$?
  verify_checkout
  exit "$parity_status"
)
```

`IDNUMBERS_PYTHON_PATH` is resolved against the current directory. The check needs Python 3.9 or
newer (`python3`, or the interpreter named by `PYTHON`) and uses only its standard library. Both
this command and CI run the normal clean, dual CJS/ESM build before comparing and abort if it
fails. This rebuild uses the current source and configuration rather than trusting file
modification times ([#335](https://github.com/identique/idnumbers-npm/issues/335)).

Callers that have **already built the current source/configuration** may instead pass
`npm run parity -- --no-build` with the same environment. This loads existing `dist/cjs` output
without checking its freshness; the caller owns that prerequisite. It still exits `2` if the entry
point is missing.

The Python helper (`scripts/parity/python_validity.py`) imports the library from the given checkout
and refuses to run if `idnumbers` resolves anywhere else, so a `pip install idnumbers` on the same
machine can't be compared by accident.

Exit codes: `0` parity holds, `1` unexpected or stale divergences, `2` the check could not run (no
checkout, failed build, missing build with `--no-build`, or missing, malformed or inconsistent data
files). A run prints the Python commit and a summary in this form (letters are placeholders,
not measured totals; a passing run needs `U = S = 0`):

```text
85 countries, N vectors: M match, F TS-only input formats (allowed), A allowlisted divergences, U unexpected, S stale
```

When `GITHUB_STEP_SUMMARY` is set (as in CI), the summary line and the first 50 failure lines are also
appended to it, followed by `…and N more (see the job log)` if there are more. The console output
always lists every failure.

## The comparison rule

The libraries accept different surface formats. TypeScript takes compact forms, lowercase input and
extra separators for many countries ([INPUT_FORMATS.md](INPUT_FORMATS.md)), where Python requires
one exact layout: CHE `756.1234.5678.97`, CHL `11.111.111-1`, SWE `811218-9876`.
Both the former pin and released Python accept compact NLD `123456782` alongside fully dotted `1234.56.782`, but
rejects partial-dot layouts; Node's existing partial-dot acceptance is unchanged.
So for each vector the harness asks Python about the input as written (`raw`) and about a few
renderings of it (`any form`):

- the input upper-cased
- the compact form (whitespace, `.`, `-`, `/`, `(` and `)` removed), and that form upper-cased
- for NLD (9 digits), CHE (13 digits), CHL (7 or 8 digits plus a digit or `K`) and SWE (10 digits),
  the compact upper-cased form rendered in a Python-accepted layout

Then, with `ts` as the TypeScript result:

| Result                                              | Outcome                                                          |
| --------------------------------------------------- | ---------------------------------------------------------------- |
| `ts` equals Python's `raw` result                   | match                                                            |
| `ts` is valid, `raw` is invalid, some form is valid | TS accepts an input format Python rejects. Allowed, only counted |
| anything else                                       | divergence, `ts-only` (TS valid) or `python-only` (Python valid) |

A divergence passes only if `parity/allowlist.json` lists that exact vector for that country and
direction.

### Python classes

The class compared for a country is `idnumbers.nationalid.<CODE>.NationalID`, except:

| Country | Python classes                                          | Why                                                                          |
| ------- | ------------------------------------------------------- | ---------------------------------------------------------------------------- |
| AUS     | `aus.medicare.MedicareNumber`                           | Python's `AUS.NationalID` aliases the driver licence; TS registers Medicare  |
| GRC     | `grc.tax_id.TaxIdentityNumber`                          | Python's `GRC.NationalID` aliases the identity card; TS registers the tax ID |
| BGD     | `BGD.NationalID`, `BGD.OldNationalID`                   | TS registers the union of both formats                                       |
| LKA     | `LKA.NationalID`, `LKA.OldNationalID`                   | TS registers the union of both formats                                       |
| SMR     | `SMR.SocialSecurityNumber`, `SMR.TaxRegistrationNumber` | TS registers the union of both types                                         |

With several classes, an input is Python-valid if any of them validates it. An exception raised by
Python (for example `OverflowError` for some LKA dates) counts as invalid, because TS returns
`false` there.

PRT is compared with Python's `PRT.NationalID` (an alias of `CivilIDNumber`). TS registers the type
under the label "Tax Identification Number" (NIF), but its format and mod-11 check match
`CivilIDNumber`, so parity holds; the label is not changed here.

## The corpus

`parity/corpus.json` maps each compared country to a list of seed inputs:

```json
{ "ALB": ["I90308094A", "J00101000A"], "ARE": ["784-1952-0464048-6"] }
```

Keys are sorted and each list is sorted and unique. Each list holds the country's
`METADATA.example`, the inputs of the Python test file for the class compared, a sample of
impossible-date candidates from the #205 audit, and pins for known divergences.

The harness expands every seed into vectors, deduplicated per country:

1. the seed itself
2. its compact form
3. one copy per alphanumeric position with that character bumped (a digit becomes the next digit,
   `9` wrapping to `0`; a letter becomes the next letter of the same case, `Z` to `A` and `z` to `a`)
4. the seed without its last character
5. the seed with `0` appended

A vector is reported with the first seed that produced it.

### Adding vectors

- **New country:** add a corpus entry with the Python test file's inputs (verbatim, including case
  and separators) and the country's `METADATA.example`. If Python has no such country, add its code
  to `tsOnlyCountries` in `parity/allowlist.json` instead.
- **Changed country:** add new Python test inputs or new pins for the change to that country's
  entry, keeping the list sorted and unique.

`src/__tests__/issue-133-parity-data.test.ts` needs no Python. It fails when the corpus and
`tsOnlyCountries` don't account for exactly the registered countries, when a list is unsorted or
lacks its `METADATA.example`, or when an allowlisted vector no longer behaves as the entry says on
the TS side.

## Python 1.24.0 corpus refresh (#340)

The refresh keeps all 1,470 previous seeds and adds 105, for 1,575 seeds and 22,229
deduplicated vectors across the same 85 countries:

| Country   | Added seeds | Added deduplicated vectors | Witness scope                                                                                |
| --------- | ----------: | -------------------------: | -------------------------------------------------------------------------------------------- |
| CAN       |          12 |                        146 | Every SIN prefix, plus checksum-correct rejected controls                                    |
| FIN       |          15 |                        208 | Issued-serial edges, century markers, impossible dates                                       |
| ISL       |          22 |                        286 | Six upstream synthetic witnesses, centuries, leap dates, former remainder-10 case            |
| LVA       |          26 |                        377 | Modern prefixes/unverified final digit; legacy date, century and checksum edges              |
| IDN       |          24 |                        446 | Papua addition endpoints, female leap dates, exclusions and invalid day/date/serial controls |
| FRA       |           4 |                         70 | Departments 95/96, rejected 00 and bad checksum                                              |
| NLD       |           2 |                         24 | Partial-dot layouts, retaining compact and fully dotted controls                             |
| **Total** |     **105** |                  **1,557** | No country, primary mapping or acceptance-policy changes                                     |

CAN/FIN/ISL/LVA boundaries are copied or derived from the
[Python 1.24.0 country tests](https://github.com/identique/idnumbers/tree/1ab0237943a88d1f9e7e8643f08188d183f416bf/tests/nationalid).
ISL's six synthetic inputs are specifically `WITHOUT_CHECK_DIGIT` in
[the pinned test_ISL.py](https://github.com/identique/idnumbers/blob/1ab0237943a88d1f9e7e8643f08188d183f416bf/tests/nationalid/test_ISL.py).
The upstream test attributes them to Registers Iceland. The other generated controls are
synthetic too; none is a claim of an issued identity.

IDN samples the first/last approved additions in each new province:
`930106/930305`, `940101/940805`, `950101/950832`, `960101/967110`.
Each first endpoint also has a female leap-day control. Exclusions include `930101`, `940109`,
`930123`, `939901` and `970101`. The other seven controls reject impossible dates/day offsets or
serial zero. The fixture provenance is in [IDN_DISTRICTS.md](IDN_DISTRICTS.md); #270 directly tests
all 504 additions. Shared-corpus sampling is not exhaustive district coverage.

### Before/after verification

These are measurements, not permanent expected totals. Each Node source was compiled with a fresh
dual CJS/ESM build (Node 22.18.0). Both Python source trees were detached at their exact commits;
Python 3.12.12 ran with bytecode writes disabled, and both trees were clean before and after.
The former Python pin was `28d33f3db83f6dcb657100d0ed19fa7c9e1bd90c`; the release pin is
`1ab0237943a88d1f9e7e8643f08188d183f416bf`.

| Node source / parity data          | Python pin | Vectors | Matches | Format only | Allowlisted | Unexpected | Stale |
| ---------------------------------- | ---------- | ------: | ------: | ----------: | ----------: | ---------: | ----: |
| Released Node 2.3.0, original data | Former     |  20,672 |  19,715 |         458 |         499 |          0 |     0 |
| Released Node 2.3.0, original data | 1.24.0     |  20,672 |  19,586 |         457 |         499 |        130 |     0 |
| Integrated base, original data     | Former     |  20,672 |  19,597 |         457 |         618 |          0 |     0 |
| Integrated base, repin only        | 1.24.0     |  20,672 |  19,726 |         457 |         489 |          0 |     0 |
| Integrated base, expanded corpus¹  | Former     |  22,229 |  20,767 |         466 |         618 |        378 |     0 |
| Integrated base, final parity data | 1.24.0     |  22,229 |  21,274 |         466 |         489 |          0 |     0 |

¹ Diagnostic only: the old pin and its allowlist are not compatible with the new regression
coverage. CI uses the last row.

To reproduce, use separate Node checkouts of released commit
`782680de876c807e2814cd1e5448c85f80c38a9b` and integrated base
`c6d504706355c4d0953af6888e8b2d31e839c0d2`. Build each checkout after installing its dependencies
and run it against both verified Python checkouts using the environment above. The released Node
commit requires an explicit `npm run build` before parity. In scratch copies of the integrated
base, use the refreshed allowlist only with the release pin, and substitute the refreshed corpus
only for the expanded-corpus rows. The harness reports every unexpected vector and its seed.

Running the original Node release against Python 1.24.0 reproduced all 130 differences reported in
[#340](https://github.com/identique/idnumbers-npm/issues/340): CAN 2, FIN 2, ISL 114 and LVA 12.
CAN's formatted `003-456-712` was previously format-only and its compact `003456712` was a
match; both became divergences before Node implemented the prefix rule. After
[#336](https://github.com/identique/idnumbers-npm/issues/336), both implementations reject the
formatted input as written under either pin, leaving just the compact input as an old-pin
allowance. That formatted vector and five newly added formatted CAN vectors stay matches even
though their compact forms become invalid in Python 1.24.0.

Holding the integrated Node build constant, the only classification changes on the original
corpus are the 129 old-pin allowances that become matches. Of the newly
covered vectors, exactly 378 diverge on the former pin and all become matches on 1.24.0:

| Country | Existing allowance → match | Added old-pin divergence → match | Why                                                                                                                                     |
| ------- | -------------------------: | -------------------------------: | --------------------------------------------------------------------------------------------------------------------------------------- |
| CAN     |                          1 |                                5 | Compact, checksum-correct SINs starting with 0 or 8 are now invalid ([Python #635](https://github.com/identique/idnumbers/issues/635)). |
| FIN     |                          2 |                                9 | Issued serials must be 002–899 ([Python #639](https://github.com/identique/idnumbers/issues/639)).                                      |
| ISL     |                        114 |                              110 | Python stops verifying the ninth digit and accepts century digit 8 ([Python #638](https://github.com/identique/idnumbers/issues/638)).  |
| LVA     |                         12 |                               95 | Python no longer checks the final digit for modern prefixes 32–39 ([Python #440](https://github.com/identique/idnumbers/issues/440)).   |
| IDN     |                          0 |                              159 | The old Python district list lacks the approved Papua additions ([Python #430](https://github.com/identique/idnumbers/issues/430)).     |

The old CAN/FIN divergences were `python-only`; ISL/LVA and the new IDN ones were `ts-only`.
FRA contributes 70 matches under both pins: department 96 is now accepted by Node's partial
[#268](https://github.com/identique/idnumbers-npm/issues/268) fix, and the controls exercise
department 95, department 00 and a bad checksum without comparing any parse fields.
No other existing vectors changed classification or normalized Python validity.

The refreshed corpus adds 1,548 matches and nine format-only vectors on 1.24.0. Seven are the
valid hyphenated CAN witnesses (one for each accepted first digit, 2–7 and 9; a first-digit-1
witness already existed), whose compact forms Python accepts. The other two are the NLD
partial-dot witnesses described below. No added vectors require an allowance.

The two NLD additions are parity/docs-only: `1234.56782` and `123456.782`. They do not change
Node's existing policy or the adapter's normalization, and receive no allowance. The compact and
fully dotted controls already existed. This supplies the format coverage tracked in
[#292](https://github.com/identique/idnumbers-npm/issues/292), without addressing eight-digit
inputs or malformed standalone-checksum behavior. The neutral `tsOnlyCountries: []` example
addresses the docs portion of [#325](https://github.com/identique/idnumbers-npm/issues/325), not
its decision-issue audit. Both tracking issues remain open.

After the source commit is merged, notify the Python project of that exact commit so its
vendored Node corpus/golden can be refreshed. Do not modify Python from this task.

## The allowlist

`parity/allowlist.json` holds the TS-only countries (none at present) and the known divergences:

```json
{
  "tsOnlyCountries": [],
  "divergences": [
    {
      "country": "DEU",
      "direction": "ts-only",
      "issue": 266,
      "reason": "TS accepts a number with a leading 0; Python rejects it.",
      "ids": ["00345678918"]
    }
  ]
}
```

There is one entry per country and direction. `issue` is the tracking issue and `ids` are the
exact vectors, sorted. Every id must be a divergence in the stated direction, or the check fails
with a stale entry and says which of these it is:

- not in the expanded corpus (the seed that produced it changed or was removed)
- no longer diverges (the libraries now agree; remove the id)
- now diverges the other way (move it to the other entry)

Fixing a divergence therefore also means deleting its ids from the allowlist.

## When the check fails

An unexpected divergence prints the country, the vector and the seed it came from, plus a
paste-ready allowlist snippet with `"issue": 0` and `"reason": "TODO"`. Then either:

1. **Fix the TS side.** The Python library is the source of truth, so a difference is a bug here
   unless there is a reason to keep it.
2. **Keep the difference on purpose.** File an issue that records the decision, then add the ids to
   `parity/allowlist.json` with that issue number and a one-sentence reason. Don't merge the
   snippet with `0` or `TODO`.

## Current divergences

The four temporary old-pin groups for CAN, FIN, ISL and LVA (129 records) were the only removals
in #340. #276 had already removed ten resolved legacy LVA records. The 489 remaining records
retain their original vectors, directions and reasons, including all unresolved #323 policy
differences.

| Country | Direction   | Issue                                                         | Ids | Reason                                                                                                                                                   |
| ------- | ----------- | ------------------------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUT     | ts-only     | [#236](https://github.com/identique/idnumbers-npm/issues/236) | 13  | TS accepts a 10-digit form with no real checksum; Python's TaxIDNumber accepts only the 9-digit form                                                     |
| BGR     | python-only | [#260](https://github.com/identique/idnumbers-npm/issues/260) | 2   | Python treats a mod-11 remainder of 10 as check digit 0; TS rejects it                                                                                   |
| CZE     | python-only | [#265](https://github.com/identique/idnumbers-npm/issues/265) | 10  | Python accepts 9-digit birth numbers up to 1953; TS requires 10 digits                                                                                   |
| CZE     | ts-only     | [#313](https://github.com/identique/idnumbers-npm/issues/313) | 1   | TS accepts a birth number dated in the future; Python rejects it                                                                                         |
| DEU     | ts-only     | [#266](https://github.com/identique/idnumbers-npm/issues/266) | 1   | TS accepts a number with a leading 0; Python rejects it                                                                                                  |
| DOM     | ts-only     | [#323](https://github.com/identique/idnumbers-npm/issues/323) | 2   | TS also accepts python-stdnum's list of cédulas that fail the Luhn check; Python leaves the list out                                                     |
| ECU     | python-only | [#323](https://github.com/identique/idnumbers-npm/issues/323) | 2   | Python accepts 6 as the third digit; TS allows only 0-5                                                                                                  |
| EGY     | python-only | [#323](https://github.com/identique/idnumbers-npm/issues/323) | 42  | TS requires one of 28 known governorate codes; Python accepts any two digits                                                                             |
| GEO     | ts-only     | [#269](https://github.com/identique/idnumbers-npm/issues/269) | 129 | TS accepts 9-digit numbers; Python now requires 11 digits                                                                                                |
| GTM     | python-only | [#323](https://github.com/identique/idnumbers-npm/issues/323) | 54  | Python checks only the layout, department 01-22 and municipality 01-99; TS also verifies the mod-11 check digit and each department's municipality count |
| IRN     | ts-only     | [#272](https://github.com/identique/idnumbers-npm/issues/272) | 1   | TS accepts the repeated-digit code 1111111111; Python rejects repeated-digit codes                                                                       |
| ISR     | ts-only     | [#290](https://github.com/identique/idnumbers-npm/issues/290) | 1   | TS accepts the all-zero number 000000000, which Python rejects                                                                                           |
| NZL     | ts-only     | [#237](https://github.com/identique/idnumbers-npm/issues/237) | 27  | TS accepts any 7 or 8 letters or digits; Python requires two ASCII letters followed by six digits                                                        |
| SAU     | python-only | [#323](https://github.com/identique/idnumbers-npm/issues/323) | 97  | TS enforces the Luhn check digit; Python checks only the layout                                                                                          |
| SRB     | ts-only     | [#219](https://github.com/identique/idnumbers-npm/issues/219) | 1   | TS region-code allow-list differs from Python's block list                                                                                               |
| SVK     | python-only | [#283](https://github.com/identique/idnumbers-npm/issues/283) | 11  | Python accepts 9-digit pre-1954 birth numbers and a remainder of 10 with check digit 0; TS rejects them                                                  |
| SVN     | python-only | [#219](https://github.com/identique/idnumbers-npm/issues/219) | 4   | TS region-code allow-list differs from Python's block list                                                                                               |
| SVN     | ts-only     | [#219](https://github.com/identique/idnumbers-npm/issues/219) | 2   | TS region-code allow-list differs from Python's block list                                                                                               |
| VEN     | ts-only     | [#238](https://github.com/identique/idnumbers-npm/issues/238) | 47  | TS accepts E, J and G prefixes and 7- or 9-digit numbers; Python accepts only V and 8 digits                                                             |
| ZWE     | python-only | [#287](https://github.com/identique/idnumbers-npm/issues/287) | 3   | Check letter: Python reads the office code and number as one integer mod 23, TS sums the digits mod 23                                                   |
| ZWE     | ts-only     | [#287](https://github.com/identique/idnumbers-npm/issues/287) | 39  | Check letter: Python reads the office code and number as one integer mod 23, TS sums the digits mod 23                                                   |
