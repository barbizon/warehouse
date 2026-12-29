// The backend returns English `{error}` strings. This maps the known ones (read from
// backend/internal/httpapi/*.go) to translation keys. Unknown messages stay as they are.
import { getLang, translate } from '../i18n'
import type { Key } from './en'

const EXACT: Record<string, Key> = {
  'invalid request body': 'srv.invalidBody',
  'internal server error': 'srv.internal',
  'too many attempts, try again in a minute': 'srv.tooManyAttempts',
  'your session has expired, please sign in again': 'srv.sessionExpired',
  'please sign in': 'srv.pleaseSignIn',
  'this action is for visitor accounts': 'srv.visitorOnly',
  'staff access only': 'srv.staffOnly',
  'this staff account no longer exists': 'srv.staffGone',
  'main admin access only': 'srv.mainAdminOnly',
  'you can only manage your own warehouse': 'srv.ownWarehouseOnly',
  'this email is already registered, please sign in': 'srv.emailTaken',
  'wrong email or password': 'srv.wrongEmailPassword',
  'this account is locked': 'srv.accountLocked',
  'you cannot lock your own account': 'srv.lockSelf',
  'wrong username or password': 'srv.wrongUsernamePassword',
  'this account no longer exists': 'srv.accountGone',
  'the current password is wrong': 'srv.currentPasswordWrong',
  "the price must be from 0 to 100000": 'srv.priceRange',
  'posting items is not open to users': 'srv.userItemsClosed',
  'sales are not included for your warehouse': 'srv.noSales',
  'items are not included for your warehouse': 'srv.noItems',
  "your plan does not include opening hours": 'srv.planNoHours',
  'choose a plan': 'srv.choosePlan',
  'only the warehouse owner can send this request': 'srv.ownerOnlyRequest',
  'a trusted warehouse has no limits': 'srv.trustedNoLimits',
  'choose a plan or ask for a custom plan': 'srv.choosePlanOrCustom',
  'plans are not available': 'srv.plansOff',
  'choose a period': 'srv.choosePeriod',
  'choose at least one period': 'srv.periodsNone',
  'you already have a request waiting': 'srv.requestWaiting',
  "only a plan request can be approved; set the warehouse's limits instead": 'srv.onlyPlanApprove',
  "opening times on the same day overlap": 'srv.hoursOverlap',
  "at most 3 opening times a day": 'srv.hoursMax',
  "closing time must be after opening time": 'srv.hoursOrder',
  "times must look like 09:30": 'srv.hoursFormat',
  "choose a day of the week": 'srv.hoursDay',
  "send the opening hours as a list": 'srv.hoursList',
  'photos per item or sale must be from 1 to 12': 'srv.photosRange',
  'warehouses per owner must be from 1 to 50': 'srv.warehousesRange',
  'an owner needs at least one warehouse': 'srv.ownerNeedsOne',
  'this owner reached their warehouse limit': 'srv.ownerAtLimit',
  'owner or warehouse not found': 'srv.ownerOrWarehouseNotFound',
  'your plan allows no more warehouses': 'srv.noMoreWarehouses',
  'the main admin opens warehouses directly': 'srv.adminOpensDirectly',
  'too many photos for one item or sale': 'srv.photosTooMany',
  'this warehouse is disabled': 'srv.warehouseDisabled',
  "choose 1 to 5 stars": 'srv.rateStars',
  "you cannot rate your own warehouse": 'srv.rateOwn',
  "limits must be numbers from 0 to 100000": 'srv.limitsRange',
  "you reached the limit of items for sale": 'srv.limitItemsActive',
  "you reached this month's limit of new items": 'srv.limitItemsMonth',
  "you reached the limit of active sales": 'srv.limitSalesActive',
  "you reached this month's limit of new sales": 'srv.limitSalesMonth',
  'this email is already used by a staff account': 'srv.staffEmailTaken',
  'this request was already handled': 'srv.reqHandled',
  'you already manage a warehouse': 'srv.alreadyOwner',
  'you already have a warehouse request waiting': 'srv.storeReqWaiting',
  'please accept the terms and privacy policy': 'srv.acceptTerms',
  'the password is wrong': 'srv.passwordWrong',
  'warehouse not found': 'srv.warehouseNotFound',
  'opening not found': 'srv.openingNotFound',
  'item not found': 'srv.itemNotFound',
  'questions are turned off here': 'srv.questionsOff',
  'request not found': 'srv.requestNotFound',
  'account not found': 'srv.accountNotFound',
  'image not found': 'srv.imageNotFound',
  'owner account not found (the main admin cannot be deleted)': 'srv.ownerNotFound',
  'the end time must be after the start time': 'srv.endBeforeStart',
  'an item can have at most 12 photos': 'srv.maxPhotos',
  'this is not a backup file': 'srv.notBackup',
  'choose a backup file': 'srv.chooseBackup',
  'this download link has expired': 'srv.linkExpired',
  'tasks are not open for this warehouse': 'srv.tasksClosed',
  'plan not found': 'srv.planNotFound',
  'step not found': 'srv.stepNotFound',
  'note not found': 'srv.noteNotFound',
  'sale not found': 'srv.saleNotFound',
  'the text is too long': 'srv.textTooLong',
  'enter a name': 'srv.enterName',
  'enter a valid date': 'srv.validDate',
  'unknown status': 'srv.unknownStatus',
  'write a note': 'srv.writeNote',
  'your trial period has ended': 'srv.trialEnded',
  'choose the date the trial ends': 'srv.trialDate',
  'the trial must be from 1 to 3650 days': 'srv.trialDays',
  'the end is before the start': 'srv.endBeforeStart2',
  'choose a photo to upload': 'srv.choosePhoto',
  'the photo is too large (maximum 5 MB)': 'srv.photoTooLarge',
  'only JPEG, PNG, WebP or GIF photos can be uploaded': 'srv.photoType',
  'please enter a valid email address': 'srv.invalidEmail',
  'password must be at most 72 bytes': 'srv.passwordMax',
  'price must be a positive number': 'srv.priceInvalid',
  'currency must be a 3-letter code such as ILS': 'srv.currencyInvalid',
  'the web address must be 2-60 lowercase letters, digits and dashes, e.g. old-port-warehouse': 'srv.webAddressInvalid',
  'this web address is already used by another warehouse': 'srv.webAddressTaken',
  'username must be 3-40 letters, digits, dots, dashes or underscores': 'srv.usernameInvalid',
  'choose the warehouse this owner manages': 'srv.chooseWarehouse',
  'this username is already taken': 'srv.usernameTaken',
  'this opening is not open for replies': 'srv.openingNotOpen',
  'the item does not belong to this warehouse': 'srv.itemWrongWarehouse',
  'invalid push subscription': 'srv.invalidPush',
  'push notifications are not configured on the server': 'srv.pushNotConfigured',
  'enable notifications on this device first': 'srv.enablePushFirst',
}

// The server's English names plans, which owners must not see while Business is off.
const REWORDED = new Set(['your plan does not include opening hours', 'your plan allows no more warehouses'])

const FIELDS: Record<string, Key> = {
  title: 'field.title',
  name: 'field.name',
  description: 'field.description',
  category: 'field.category',
  message: 'field.message',
  tagline: 'field.tagline',
  address: 'field.address',
  text: 'field.text',
  starts_at: 'field.starts_at',
  ends_at: 'field.ends_at',
  photo: 'field.photo',
  image_url: 'field.image_url',
  price: 'field.price',
  currency: 'field.currency',
  status: 'field.status',
}

const OPTIONS: Record<string, Key> = {
  draft: 'option.draft',
  published: 'option.published',
  cancelled: 'option.cancelled',
  available: 'option.available',
  sold: 'option.sold',
  all: 'option.all',
  pending: 'option.pending',
  answered: 'option.answered',
  closed: 'option.closed',
  coming: 'option.coming',
  not_coming: 'option.not_coming',
}

const field = (f: string) => (FIELDS[f] ? translate(FIELDS[f]) : f)
const option = (o: string) => (OPTIONS[o] ? translate(OPTIONS[o]) : o)

// Patterns from validate.go: "%s is required", "%s must be at most %d characters", ...
const PATTERNS: { re: RegExp; run: (m: RegExpMatchArray) => string }[] = [
  { re: /^(\w+) is required$/, run: m => translate('srv.required', { field: field(m[1]) }) },
  { re: /^(\w+) must be at most (\d+) characters$/, run: m => translate('srv.maxChars', { field: field(m[1]), max: m[2] }) },
  { re: /^password must be at least (\d+) characters$/, run: m => translate('srv.passwordMin', { min: m[1] }) },
  { re: /^(\w+) is too long$/, run: m => translate('srv.tooLong', { field: field(m[1]) }) },
  { re: /^(\w+) must be an uploaded photo or an https:\/\/ link$/, run: m => translate('srv.photoOrLink', { field: field(m[1]) }) },
  { re: /^(\w+) must be a date and time$/, run: m => translate('srv.dateTime', { field: field(m[1]) }) },
  { re: /^(\w+) must be one of: (.+)$/, run: m => translate('srv.oneOf', { field: field(m[1]), options: m[2].split(', ').map(option).join(', ') }) },
]

/** Translate a server error message into the current language; unknown messages are returned unchanged. */
export function translateServerError(message: string): string {
  if (getLang() === 'en' && !REWORDED.has(message)) return message
  const key = EXACT[message]
  if (key) return translate(key)
  for (const p of PATTERNS) {
    const m = message.match(p.re)
    if (m) return p.run(m)
  }
  return message
}
