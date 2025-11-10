"use server";

import db from "@/utils/db";
import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import {
  imageSchema,
  productSchema,
  reviewSchema,
  validateWithZodSchema,
} from "./schemas";
import { deleteImage, uploadImage } from "./subabase";
import { revalidatePath } from "next/cache";
import { Cart } from "@prisma/client";

const renderError = (error: unknown): { message: string } => {
  if (error === null || typeof error !== "object") {
    return { message: "An error occurred" };
  }
  console.log(error);
  return {
    message: error instanceof Error ? error.message : "An error occurred",
  };
};

const getAuthUser = async () => {
  const user = await currentUser();
  if (!user) {
    throw new Error("You must be logged in to access this route");
  }
  return user;
};
const getAdminUser = async () => {
  const user = await getAuthUser();
  if (user.id !== process.env.ADMIN_USER_ID) redirect("/");
  return user;
};

export const createProductAction = async (
  prevState: unknown,
  formData: FormData
): Promise<{ message: string }> => {
  const user = await getAuthUser();
  try {
    const rawData = Object.fromEntries(formData);
    const file = formData.get("image") as File;
    const validatedFields = validateWithZodSchema(productSchema, rawData);
    const validatedFile = validateWithZodSchema(imageSchema, { image: file });
    const fullPath = await uploadImage(validatedFile.image);

    await db.product.create({
      data: {
        ...validatedFields,
        image: fullPath,
        clerkId: user.id,
      },
    });
  } catch (error) {
    return renderError(error);
  }
  redirect("/admin/products");
};

export const fetchSingleProduct = async (productId: string) => {
  try{

    const product = await db.product.findUnique({
      where: {
        id: productId,
    },
  });
  if (!product) {
    redirect("/products");
  }
  return product;
} catch (error) {
    console.error("fetchSingleProduct error:", error);  
}
};

export const fetchFeaturedProducts = async () => {
  try {
    const products = await db.product.findMany({
      where: {
        featured: true,
      },
    });
    return products;
  } catch (error) {
    console.error("fetchFeaturedProducts error:", error);
    // Return an empty list when DB is not reachable so the site can still render in dev
    return [];
  }
};

export const fetchAllProducts = async ({ search = "" }: { search: string }) => {
  try {
    const products = await db.product.findMany({
      where: {
        OR: [
          {
            name: {
              contains: search,
              mode: "insensitive",
            },
          },
          {
            company: {
              contains: search,
              mode: "insensitive",
            },
          },
        ],
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    return products;
  } catch (error) {
    console.error("fetchAllProducts error:", error);
    return [];
  }
};

export const fetchAdminProducts = async () => {
  await getAdminUser();
  try {
    const products = await db.product.findMany({
      orderBy: {
        createdAt: "desc",
      },
    });
    return products;
  } catch (error) {
    console.error("fetchAdminProducts error:", error);
    return [];
  }
};

export const fetchAdminProductDetails = async (productId: string) => {
  await getAdminUser();
  try {
    const product = await db.product.findUnique({
      where: {
        id: productId,
      },
    });
    if (!product) redirect("/admin/products");
    return product;
  } catch (error) {
    console.error("fetchAdminProductDetails error:", error);
    redirect("/admin/products");
  }
};

export const updateProductAction = async (
  prevState: unknown,
  formData: FormData
) => {
  await getAdminUser();
  try {
    const productId = formData.get("id") as string;
    const rawData = Object.fromEntries(formData);

    const validatedFields = validateWithZodSchema(productSchema, rawData);

    await db.product.update({
      where: {
        id: productId,
      },
      data: {
        ...validatedFields,
      },
    });
    revalidatePath(`/admin/products/${productId}/edit`);
    return { message: "Product updated successfully" };
  } catch (error) {
    return renderError(error);
  }
};
export const updateProductImageAction = async (
  prevState: unknown,
  formData: FormData
) => {
  await getAuthUser();
  try {
    const image = formData.get("image") as File;
    const productId = formData.get("id") as string;
    const oldImageUrl = formData.get("url") as string;

    const validatedFile = validateWithZodSchema(imageSchema, { image });
    const fullPath = await uploadImage(validatedFile.image);
    await deleteImage(oldImageUrl);
    await db.product.update({
      where: {
        id: productId,
      },
      data: {
        image: fullPath,
      },
    });
    revalidatePath(`/admin/products/${productId}/edit`);
    return { message: "Product Image updated successfully" };
  } catch (error) {
    return renderError(error);
  }
};

export const deleteProductAction = async (prevState: { productId: string }) => {
  const { productId } = prevState;
  await getAdminUser();

  try {
    const product = await db.product.delete({
      where: {
        id: productId,
      },
    });
    await deleteImage(product.image);
    revalidatePath("/admin/products");
    return { message: "product removed" };
  } catch (error) {
    return renderError(error);
  }
};

export const fetchFavoriteId = async ({ productId }: { productId: string }) => {
  try {
    const user = await getAuthUser();
    const favorite = await db.favorite.findFirst({
      where: {
        productId,
        clerkId: user.id,
      },
      select: {
        id: true,
      },
    });
    return favorite?.id || null;
  } catch (error) {
    console.error("fetchFavoriteId error:", error);
    return null;
  }
};

export const toggleFavoriteAction = async (prevState: {
  productId: string;
  favoriteId: string | null;
  pathname: string;
}) => {
  const user = await getAuthUser();
  const { productId, favoriteId, pathname } = prevState;
  try {
    if (favoriteId) {
      await db.favorite.delete({
        where: {
          id: favoriteId,
        },
      });
    } else {
      await db.favorite.create({
        data: {
          productId,
          clerkId: user.id,
        },
      });
    }
    revalidatePath(pathname);
    return { message: favoriteId ? "Removed from Faves" : "Added to Faves" };
  } catch (error) {
    return renderError(error);
  }
};

export const fetchUserFavorites = async () => {
  try {
    const user = await getAuthUser();
    const favorites = await db.favorite.findMany({
      where: {
        clerkId: user.id,
      },
      include: {
        product: true,
      },
    });
    return favorites;
  } catch (error) {
    console.error("fetchUserFavorites error:", error);
    return [];
  }
};

export const createReviewAction = async (
  prevState: unknown,
  formData: FormData
) => {
  const user = await getAuthUser();
  try {
    const rawData = Object.fromEntries(formData);
    const validatedFields = validateWithZodSchema(reviewSchema, rawData);
    await db.review.create({
      data: {
        ...validatedFields,
        clerkId: user.id,
      },
    });
    revalidatePath(`/products/${validatedFields.productId}`);
    return { message: "Review created successfully" };
  } catch (error) {
    return renderError(error);
  }
};

export const fetchProductReviews = async (productId: string) => {
  try {
    const reviews = await db.review.findMany({
      where: {
        productId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    return reviews;
  } catch (error) {
    console.error("fetchProductReviews error:", error);
    return [];
  }
};
export const fetchProductRating = async (productId: string) => {
  try {
    const result = await db.review.groupBy({
      by: ["productId"],
      _avg: {
        rating: true,
      },
      _count: {
        rating: true,
      },
      where: {
        productId,
      },
    });
    return {
      rating: result[0]?._avg.rating?.toFixed(1) ?? 0,
      count: result[0]?._count.rating ?? 0,
    };
  } catch (error) {
    console.error("fetchProductRating error:", error);
    return { rating: 0, count: 0 };
  }
};

export const fetchProductReviewsByUser = async () => {
  try {
    const user = await getAuthUser();
    const reviews = await db.review.findMany({
      where: {
        clerkId: user.id,
      },
      select: {
        id: true,
        rating: true,
        comment: true,
        product: {
          select: {
            image: true,
            name: true,
          },
        },
      },
    });
    return reviews;
  } catch (error) {
    console.error("fetchProductReviewsByUser error:", error);
    return [];
  }
};
export const deleteReviewAction = async (prevState: { reviewId: string }) => {
  const { reviewId } = prevState;
  const user = await getAuthUser();

  try {
    await db.review.delete({
      where: {
        id: reviewId,
        clerkId: user.id,
      },
    });

    revalidatePath("/reviews");
    return { message: "Review deleted successfully" };
  } catch (error) {
    return renderError(error);
  }
};
export const findExistingReview = async (userId: string, productId: string) => {
  try {
    return await db.review.findFirst({
      where: {
        clerkId: userId,
        productId,
      },
    });
  } catch (error) {
    console.error("findExistingReview error:", error);
    return null;
  }
};

export const fetchCartItems = async () => {
  try {
    const { userId } = await auth();

    const cart = await db.cart.findFirst({
      where: {
        clerkId: userId ?? "",
      },
      select: {
        numItemsInCart: true,
      },
    });
    return cart?.numItemsInCart || 0;
  } catch (error) {
    console.error("fetchCartItems error:", error);
    // If DB is down or misconfigured, don't crash the server — return 0 items for the cart
    return 0;
  }
};

const fetchProduct = async (productId: string) => {
  try {
    const product = await db.product.findUnique({
      where: {
        id: productId,
      },
    });

    if (!product) {
      throw new Error("Product not found");
    }
    return product;
  } catch (error) {
    console.error("fetchProduct error:", error);
    throw error;
  }
};

const includeProductClause = {
  cartItems: {
    include: {
      product: true,
    },
  },
};

export const fetchOrCreateCart = async ({
  userId,
  errorOnFailure = false,
}: {
  userId: string;
  errorOnFailure?: boolean;
}) => {
  try {
    let cart = await db.cart.findFirst({
      where: {
        clerkId: userId,
      },
      include: includeProductClause,
    });

    if (!cart && errorOnFailure) {
      throw new Error("Cart not found");
    }

    if (!cart) {
      cart = await db.cart.create({
        data: {
          clerkId: userId,
        },
        include: includeProductClause,
      });
    }

    return cart;
  } catch (error) {
    console.error("fetchOrCreateCart error:", error);
    // Re-throw so callers (which usually have try/catch) can handle flow appropriately
    throw error;
  }
};

const updateOrCreateCartItem = async ({
  productId,
  cartId,
  amount,
}: {
  productId: string;
  cartId: string;
  amount: number;
}) => {
  try {
    let cartItem = await db.cartItem.findFirst({
      where: {
        productId,
        cartId,
      },
    });

    if (cartItem) {
      cartItem = await db.cartItem.update({
        where: {
          id: cartItem.id,
        },
        data: {
          amount: cartItem.amount + amount,
        },
      });
    } else {
      cartItem = await db.cartItem.create({
        data: { amount, productId, cartId },
      });
    }
    return cartItem;
  } catch (error) {
    console.error("updateOrCreateCartItem error:", error);
    throw error;
  }
};

export const updateCart = async (cart: Cart) => {
  try {
    const cartItems = await db.cartItem.findMany({
      where: {
        cartId: cart.id,
      },
      include: {
        product: true, // Include the related product
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    let numItemsInCart = 0;
    let cartTotal = 0;

    for (const item of cartItems) {
      numItemsInCart += item.amount;
      cartTotal += item.amount * item.product.price;
    }
    const tax = cart.taxRate * cartTotal;
    const shipping = cartTotal ? cart.shipping : 0;
    const orderTotal = cartTotal + tax + shipping;

    const currentCart = await db.cart.update({
      where: {
        id: cart.id,
      },

      data: {
        numItemsInCart,
        cartTotal,
        tax,
        orderTotal,
      },
      include: includeProductClause,
    });
    return { currentCart, cartItems };
  } catch (error) {
    console.error("updateCart error:", error);
    throw error;
  }
};

export const addToCartAction = async (
  prevState: unknown,
  formData: FormData
) => {
  const user = await getAuthUser();
  try {
    const productId = formData.get("productId") as string;
    const amount = Number(formData.get("amount"));
    await fetchProduct(productId);
    const cart = await fetchOrCreateCart({ userId: user.id });
    await updateOrCreateCartItem({ productId, cartId: cart.id, amount });
    await updateCart(cart);
  } catch (error) {
    return renderError(error);
  }
  redirect("/cart");
};

export const removeCartItemAction = async (
  prevState: unknown,
  formData: FormData
) => {
  const user = await getAuthUser();
  try {
    const cartItemId = formData.get("id") as string;
    const cart = await fetchOrCreateCart({
      userId: user.id,
      errorOnFailure: true,
    });
    await db.cartItem.delete({
      where: {
        id: cartItemId,
        cartId: cart.id,
      },
    });

    await updateCart(cart);
    revalidatePath("/cart");
    return { message: "Item removed from cart" };
  } catch (error) {
    return renderError(error);
  }
};
export const updateCartItemAction = async ({
  amount,
  cartItemId,
}: {
  amount: number;
  cartItemId: string;
}) => {
  const user = await getAuthUser();

  try {
    const cart = await fetchOrCreateCart({
      userId: user.id,
      errorOnFailure: true,
    });
    await db.cartItem.update({
      where: {
        id: cartItemId,
        cartId: cart.id,
      },
      data: {
        amount,
      },
    });
    await updateCart(cart);
    revalidatePath("/cart");
    return { message: "cart updated" };
  } catch (error) {
    return renderError(error);
  }
};
export const createOrderAction = async () => {
  const user = await getAuthUser();
  let orderId: null | string = null;
  let cartId: null | string = null;
  try {
    const cart = await fetchOrCreateCart({
      userId: user.id,
      errorOnFailure: true,
    });
    cartId = cart.id;
    await db.order.deleteMany({
      where: {
        clerkId: user.id,
        isPaid: false,
      },
    });

    const order = await db.order.create({
      data: {
        clerkId: user.id,
        products: cart.numItemsInCart,
        orderTotal: cart.orderTotal,
        tax: cart.tax,
        shipping: cart.shipping,
        email: user.emailAddresses[0].emailAddress,
      },
    });
    orderId = order.id;
  } catch (error) {
    return renderError(error);
  }
  redirect(`/checkout?orderId=${orderId}&cartId=${cartId}`);
};
export const fetchUserOrders = async () => {
  try {
    const user = await getAuthUser();
    const orders = await db.order.findMany({
      where: {
        clerkId: user.id,
        isPaid: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    return orders;
  } catch (error) {
    console.error("fetchUserOrders error:", error);
    return [];
  }
};

export const fetchAdminOrders = async () => {
  await getAdminUser();
  try {
    const orders = await db.order.findMany({
      where: {
        isPaid: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });
    return orders;
  } catch (error) {
    console.error("fetchAdminOrders error:", error);
    return [];
  }
};
