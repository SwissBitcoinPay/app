import {
  checkLocationForm,
  initialLocationForm,
  type LocationForm
} from "@/features/tap-to-pay/location-form";
import { BUSINESS_ADDRESS_FIELD_MAX_LENGTH } from "@/lib/settings/merchant";
import { MAX_LOCATION_NAME_LENGTH } from "@/lib/tap-to-pay/link";

/*
 * The form of a new Stripe location: what it opens with, what is still missing by country, and
 * what is sent of it.
 */

const LISTED = { id: "tml_Lyon", name: "Lyon", country: "FR", line1: "Rue 1", city: "Lyon" };

const FORM: LocationForm = {
  name: "Bakery",
  line1: "Rue du Lac 12",
  line2: "",
  postalCode: "1006",
  city: "Lausanne",
  country: "CH",
  state: ""
};

describe("the form of a new location opens", () => {
  it("on a new account with its name and its detected country", () => {
    const settings = {
      businessName: "Merchant 7F3A",
      businessAddress: null,
      detectedCountry: "CH"
    };
    const empty = { line1: "", line2: "", postalCode: "", city: "", state: "" };
    expect(initialLocationForm(settings, [])).toEqual({
      ...empty,
      name: "Merchant 7F3A",
      country: "CH"
    });
    // The Stripe account's country, told by its locations, before the one detected.
    expect(initialLocationForm(settings, [LISTED]).country).toBe("FR");
    expect(initialLocationForm({ ...settings, detectedCountry: null }, []).country).toBeNull();
  });

  it("with the business's address, its country before any other", () => {
    expect(
      initialLocationForm(
        {
          businessName: "Bakery",
          businessAddress: {
            street: "Rue du Lac 12",
            postalCode: "1006",
            city: "Lausanne",
            country: "CH"
          },
          detectedCountry: "DE"
        },
        [LISTED]
      )
    ).toEqual(FORM);
  });
});

describe("a new location", () => {
  it("is sent trimmed, at most as long as each field takes", () => {
    expect(
      checkLocationForm({
        ...FORM,
        name: ` ${"n".repeat(MAX_LOCATION_NAME_LENGTH + 5)}`,
        line1: `  ${"s".repeat(BUSINESS_ADDRESS_FIELD_MAX_LENGTH + 5)}`,
        city: " Lausanne "
      })
    ).toEqual({
      location: {
        ...FORM,
        name: "n".repeat(MAX_LOCATION_NAME_LENGTH),
        line1: "s".repeat(BUSINESS_ADDRESS_FIELD_MAX_LENGTH)
      }
    });
  });

  it.each([
    ["CH", ["name", "line1", "postalCode", "city"]],
    ["IT", ["name", "line1", "postalCode", "city", "state"]],
    ["MX", ["name", "line1", "line2", "postalCode", "city", "state"]],
    ["IE", ["name", "line1", "postalCode"]],
    ["HK", ["name", "line1", "state"]],
    ["GI", ["name", "line1"]],
    [null, ["name", "line1", "postalCode", "city", "country"]]
  ])("in %s misses %j when nothing is typed", (country, missing) => {
    expect(
      checkLocationForm({
        name: " ",
        line1: " ",
        line2: "",
        postalCode: "",
        city: "",
        country,
        state: ""
      })
    ).toEqual({ missing });
  });

  it("leaves out what its country does not show, typed for another one", () => {
    expect(checkLocationForm({ ...FORM, line2: "Roma Norte", state: "CMX" })).toEqual({
      location: FORM
    });
  });
});
